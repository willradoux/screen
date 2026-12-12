# Deploy no Coolify (passo a passo manual)

Backend completo (API + bot, LiveKit, Coturn, MongoDB) numa VPS com Coolify. O frontend (nginx) vai no mesmo projeto. Arquivo usado: [`infra/coolify/docker-compose.yml`](../../infra/coolify/docker-compose.yml).

## Resumo do que vai subir

`mongo`, `api` (com o bot), `web` (nginx), `livekit`, `redis`, `egress` (gravação) e `coturn`. **Não há container `landing`**: no Coolify a LP é servida pelo próprio `web`.

| Endereço | O que aparece |
|---|---|
| `/` | Deslogado: vai para `/sobre` (a LP, a TV). Logado: vai para `/dashboard` |
| `/sobre` | A LP |
| `/dashboard` | O início do app (pede login) |
| `/call/<sala>` | A chamada (pede login e volta para a sala) |
| `/r/<sala>` | Link antigo dos convites: redireciona para `/call/<sala>` |

## 0. Cuidados com a VPS (ler antes de tudo)

A VPS tem **1 vCPU e 4 GB de RAM**, divididos entre Coolify, API, MongoDB, web, LiveKit, Egress, Redis e Coturn ([capacidade.md](capacidade.md)).

- **Snapshot da VPS** no painel da hospedagem **antes** de qualquer deploy. É o jeito mais rápido de voltar.
- **Backup do MongoDB** antes de mexer (`infra/scripts/backup.sh`; confirme que o arquivo saiu e não está vazio).
- **O Coolify faz o build NA VPS** (`npm ci` + build do Vite e da API). Com 1 vCPU e 4 GB isso pode travar a máquina e derrubar uma call em andamento. Faça o deploy **fora do horário de calls** (de madrugada ou sem evento marcado). Alternativa para depois: montar as imagens no GitHub Actions (ghcr) e o compose só puxar a imagem, sem build na VPS (é o que o `infra/docker-compose.yml` já faz).
- **LiveKit tem prioridade de CPU**: o compose já dá `cpu_shares: 4096` a ele, `256` ao Egress (gravação) e `512` ao Mongo. Não tire isso. Não grave reuniões grandes durante um evento.
- Acompanhe `docker stats` e a RAM durante o primeiro deploy. Se a máquina começar a usar swap, pare o deploy.
- Só um teste de estresse mostra quantas pessoas a VPS segura de verdade ([teste-de-carga.md](teste-de-carga.md)).

## 1. Antes de começar

Você precisa de:

- VPS com Coolify funcionando e acessível (painel com HTTPS).
- **3 domínios** (ou subdomínios) apontando o DNS tipo **A** para o IP da VPS. **Se usar Cloudflare, deixe em "somente DNS" (nuvem cinza)**, senão a mídia do LiveKit e o TURN não funcionam:
  - `api.exemplo.com` (API)
  - `live.exemplo.com` (LiveKit, sinalização)
  - `turn.exemplo.com` (TURN)
- Um domínio para o frontend, **no mesmo domínio-pai** da API (ex.: `screen.exemplo.com` e `api.screen.exemplo.com`). Isso é obrigatório: o cookie de sessão é compartilhado via `SESSION_COOKIE_DOMAIN`. Domínios de plataforma (`*.vercel.app`, `*.onrender.com`) **não** servem para isso.
- A aplicação do Discord criada ([teste-real.md](teste-real.md), passo 1), mas usando o redirect de produção: `https://api.exemplo.com/api/v1/auth/discord/callback`.
- O repositório no GitHub (público, ou privado com *Deploy Key*/GitHub App configurado no Coolify).

## 2. Abrir as portas no firewall da VPS

Mídia e TURN não passam pelo proxy (Traefik) do Coolify, então precisam estar liberadas no firewall (painel da hospedagem **e** `ufw`, se usar):

| Porta | Protocolo | Para quê |
|---|---|---|
| 80, 443 | TCP | HTTPS (Coolify/Traefik) |
| 7881 | TCP | LiveKit (mídia por TCP) |
| 7882 | UDP | LiveKit (mídia) |
| 3478 | TCP e UDP | TURN |
| 49152-49252 | UDP | Relay do TURN |

Não abra a 27017 (MongoDB) nem a 9100 (métricas).

## 3. Criar o projeto

1. No Coolify: **Projects → + Add** (nome `Screem`) → escolha o ambiente `production`.
2. **+ New Resource** → **Public Repository** (ou *Private Repository (with GitHub App / Deploy Key)*).
3. Cole `https://github.com/willradoux/Screen` e clique **Check repository**.
4. Em **Build Pack** escolha **Docker Compose**. Branch `main`.
5. **Base Directory**: `/`. **Docker Compose Location**: `/infra/coolify/docker-compose.yml`. **Continue**.

## 4. Variáveis de ambiente

Aba **Environment Variables** do recurso (o Coolify lê o compose e lista as variáveis; as com `?` no compose são obrigatórias). Preencha:

| Variável | Valor |
|---|---|
| `PUBLIC_API_URL` | `https://api.exemplo.com` |
| `WEB_URL` | `https://app.exemplo.com` |
| `SESSION_COOKIE_DOMAIN` | `.exemplo.com` (com o ponto) |
| `LIVE_DOMAIN` | `live.exemplo.com` (sem `https://`) |
| `TURN_DOMAIN` | `turn.exemplo.com` |
| `TURN_EXTERNAL_IP` | IP público da VPS |
| `TURN_PASSWORD` | `openssl rand -hex 24` |
| `MONGO_PASSWORD` | `openssl rand -hex 24` (`MONGO_USER` é opcional, padrão `screem`) |
| `LIVEKIT_API_KEY` | `openssl rand -hex 16` |
| `LIVEKIT_API_SECRET` | `openssl rand -base64 32` (**gerar**, ver abaixo) |
| `COOKIE_SECRET` | `openssl rand -base64 32` (**gerar**, ver abaixo) |
| `TOKEN_ENCRYPTION_KEY` | `openssl rand -base64 32` |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Developer Portal |
| `DISCORD_GUILD_ID` | ID do servidor Acelera DEV |
| `DISCORD_BOT_TOKEN` | Developer Portal → Bot |
| `ADMIN_ROLE_IDS` | IDs dos **cargos** de administrador (separados por vírgula, sem espaços). Quem tem qualquer um deles é ADMIN |
| `BOOTSTRAP_ADMIN_IDS` | (opcional) IDs de **pessoas** que são admin independentemente de cargo, útil como reserva |
| `OWNER_IDS` | (opcional) IDs dos **admins gerais** (donos), que moderam qualquer um, inclusive outros admins |

> **`COOKIE_SECRET` e `LIVEKIT_API_SECRET` têm que ser gerados com `openssl rand -base64 32`.** Em produção a API **recusa subir** com os valores de exemplo (commit `06a62f0`): ela fica reiniciando e o log diz qual variável está errada. O mesmo vale para `TOKEN_ENCRYPTION_KEY` (32 bytes em base64, mesmo comando). Não reaproveite valores de outro ambiente.

**`TRUST_PROXY`** (opcional, padrão `1`): número de proxies entre o usuário e a API. `1` = só o Traefik do Coolify. `2` = Cloudflare com nuvem laranja na frente + Traefik. Se estiver errado, o rate limit enxerga o IP do proxy e **bloqueia todo mundo junto**. Depois do deploy, teste com 2 ou 3 pessoas de redes diferentes.

Opcionais (têm padrão): `MEETING_MENTION_ROLE_ID`, `CORS_ORIGINS`, `TRUST_PROXY`, `LOG_LEVEL`, `EMPTY_LIVE_END_SECONDS`, `EMPTY_MEETING_END_MINUTES`.

> Os segredos ficam só no Coolify. Marque como **Is Secret**/**Build Variable** desmarcado: eles são de execução, não de build.

## 5. Domínios (Traefik do Coolify)

Na aba **Configuration** do recurso, em cada serviço, preencha **Domains** (com a porta do container depois dos dois pontos):

| Serviço | Domínio |
|---|---|
| `api` | `https://api.exemplo.com:3000` |
| `livekit` | `https://live.exemplo.com:7880` |
| `web` | `https://screen.exemplo.com:80` |
| `mongo`, `coturn` | **vazio** (não expor) |

Salve. O Coolify emite os certificados Let's Encrypt sozinho (o DNS precisa estar propagado antes).

## 6. Deploy (ordem dos passos)

1. Snapshot da VPS e backup do Mongo (seção 0). Anote o commit/tag que está rodando hoje (para voltar).
2. Confira que o DNS dos domínios já propagou e que as portas da seção 2 estão abertas.
3. Preencha as variáveis (seção 4) e os domínios (seção 5).
4. Escolha um horário sem calls e clique em **Deploy**. Acompanhe os logs. Ordem esperada: `mongo` saudável, `livekit`, `api` (healthcheck), `web`, `coturn`. A primeira vez demora alguns minutos (build na VPS).
5. Valide (abaixo). Só então avise o pessoal.

### Como validar depois de subir

```bash
curl https://api.exemplo.com/api/v1/health      # {"data":{"status":"ok",...}}
curl https://api.exemplo.com/api/v1/ready       # 200, mongo ok
curl -I https://screen.exemplo.com/healthz      # 200 (nginx do web)
```

No navegador (aba anônima, deslogado):

- `https://screen.exemplo.com/` deve abrir a LP (a URL vira `/sobre`). **Não pode ser tela branca nem 404.**
- `/dashboard`, `/call/teste` e `/r/teste` devem mandar para o login (com `?redirect=` para a rota de origem).
- Entre com o Discord, caia em `/dashboard`, crie uma sala e entre em `/call/<sala>` com câmera e microfone (teste com 2 pessoas, uma delas no 4G).

Nos logs da `api` deve aparecer o bot conectado. No Discord, rode `/config` e configure categoria, canal das lives e canal de avisos ([teste-real.md](teste-real.md), seção "Configuração pelo Discord").

> **Webhook do LiveKit:** já aponta para `http://api:3000/...` pela rede interna do compose; não precisa configurar nada no painel do LiveKit.

## 7. Frontend

Já vem no mesmo compose (serviço `web`), então não há deploy separado. Ele usa `PUBLIC_API_URL` para saber onde está a API e embute isso no build. Se você mudar `PUBLIC_API_URL`, faça **Redeploy** para reconstruir o frontend.

**`VITE_LANDING_URL` fica VAZIO** (o compose já passa `""`; não crie essa variável no Coolify). A LP sai do próprio `web`, em `/sobre`. Com ela apontando pro domínio do app, o `/` deslogado recarregava em loop e, logado, a LP nunca aparecia.

## 8. Atualizações e rotina

- **Deploy automático**: em *Configuration → Webhooks* do recurso, ative o auto-deploy e (opcional) adicione o webhook no GitHub. Sem isso, clique em **Redeploy** a cada mudança.
- **Backup do MongoDB**: o Coolify faz backup agendado de bancos criados por ele, mas aqui o Mongo vem do compose. Use `infra/scripts/backup.sh` no servidor (ele precisa do nome do container: `docker ps | grep mongo`) e **teste a restauração** ([README.md](README.md#backup-e-restauração)).
- **Logs**: aba *Logs* de cada serviço no painel.
- **Métricas**: `METRICS_PORT=9100` segue interno; para usá-las, rode o Prometheus do perfil `monitoring` do `infra/docker-compose.yml` ou adicione-o como outro recurso.

## 9. Voltar atrás

- **Deploy quebrou ou a VPS travou:** restaure o **snapshot** da hospedagem (volta tudo, inclusive o Mongo).
- **Só a aplicação deu problema:** no Coolify, **Redeploy** do commit/tag anterior (anotado no passo 1). O volume do Mongo é preservado entre deploys.
- **Dados corrompidos:** restaure o backup do Mongo ([README.md](README.md#backup-e-restauração)).
- **Preferir a LP no "/" em container próprio** (como no `infra/docker-compose.yml`): adicione ao `infra/coolify/docker-compose.yml` um serviço `landing` (`build.dockerfile: apps/web/Dockerfile.landing`, mesmo `VITE_API_URL`) e roteie por caminho no Traefik (`/` e `/lp/*` para ele, o resto para o `web`). Custa mais um nginx pequeno e a configuração de rota, por isso não foi adotado. A escolha atual (LP dentro do `web`) mexeu só em comentários do compose: para desfazer, reverta o commit `fix(infra): explica o / do Coolify...`.

## 10. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Deploy falha com `required variable X is missing` | Faltou preencher `X` na aba de variáveis |
| `Bad Gateway` em `api.` | Domínio sem `:3000` no serviço `api`; ou a API ainda subindo (veja logs) |
| Login volta com `INVALID_STATE` ou fica deslogado | `SESSION_COOKIE_DOMAIN` errado ou frontend em domínio de outro "site" (domínio de plataforma) |
| Entra na sala mas sem vídeo/áudio | Portas 7881/7882 fechadas no firewall, ou DNS do `live.` atrás da Cloudflare laranja |
| Funciona em casa, não no 4G / rede corporativa | Coturn: portas 3478 e 49152-49252 fechadas, ou `TURN_EXTERNAL_IP` errado |
| Limite de requisições "para todo mundo junto" | `TRUST_PROXY` incorreto (`1` com só o Traefik, `2` com Cloudflare na frente) |
| API reinicia sem parar logo no deploy | `COOKIE_SECRET`/`LIVEKIT_API_SECRET` de exemplo, `TOKEN_ENCRYPTION_KEY` fora de 32 bytes em base64 ou `DISCORD_*` inválidos (o log lista a variável) |
| `/` recarrega sem parar (deslogado) ou "Conhecer o screen" cai no `/dashboard` | `VITE_LANDING_URL` apontando pro domínio do app: deixe vazio e faça Redeploy |
| Bot offline | `DISCORD_BOT_TOKEN` errado; *Server Members Intent* desligado no Developer Portal |

> Nada disto foi executado numa VPS real. O compose foi subido localmente (Docker Desktop, valores de teste) com `api`, `mongo` e `web` saudáveis e as rotas conferidas, mas Traefik, Let's Encrypt, Discord real, mídia do LiveKit e TURN só aparecem no primeiro deploy. Se algo falhar, mande o log do serviço.
