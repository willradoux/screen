# Infraestrutura e deploy

Atualizado em 29/11/2026 a partir de `infra/` e `.github/workflows/`. Onde este documento e o
código divergirem, vale o código.

Tudo roda em Docker numa VPS (Hostinger KVM 1: 1 vCPU, 4 GB). Vercel e Render não são usados.

| | Hoje (lançamento `v0.2.0`) | Depois do lançamento |
|---|---|---|
| Compose | `infra/coolify/docker-compose.yml` | `infra/docker-compose.yml` |
| Proxy e HTTPS | Traefik do Coolify | Caddy (`infra/caddy/Caddyfile`) |
| Build | O Coolify monta as imagens na VPS | GitHub Actions monta e guarda no GHCR |
| Deploy | Coolify (Redeploy ou auto-deploy por webhook) | `deploy.yml`: SSH na VPS, recria só o que mudou |
| Variáveis | Aba "Environment Variables" do Coolify | `infra/.env` na VPS |
| Domínios | Painel do Coolify, por serviço | `APP_DOMAIN`, `API_DOMAIN`, `LIVE_DOMAIN`, `TURN_DOMAIN` |
| LP | Rota `/sobre` do app (sem container `landing`) | Container `landing` no `/` |
| Guia | [deploy-coolify.md](deploy-coolify.md) | [migrar-do-coolify.md](migrar-do-coolify.md) |

A decisão e o porquê estão no [ADR 001](../adr/001-lancar-no-coolify-migrar-depois.md). Até a
migração, **mudança de serviço, variável ou porta vale para os dois composes**.

O resto deste documento descreve os serviços (iguais nos dois composes, salvo `caddy` e
`landing`) e o formato de depois da migração. O que muda no Coolify está marcado.

> **Workflow Deploy:** ele pula sozinho (e termina verde) porque as Variables `APP_DOMAIN` e
> `API_DOMAIN` não existem no GitHub. É o esperado enquanto a produção for o Coolify: não
> configure essas Variables antes da migração.

Arquivos:

```
infra/
  coolify/docker-compose.yml  produção hoje (Coolify)
  docker-compose.yml        produção depois da migração (Caddy)
  docker-compose.dev.yml    desenvolvimento local (Mongo + LiveKit dev)
  .env.example              domínios, segredos e imagens (vira infra/.env na VPS)
  caddy/Caddyfile           proxy reverso + HTTPS automático
  prometheus/               prometheus.yml e alerts.yml (o serviço ainda não está no compose)
  scripts/ufw.sh            firewall
  scripts/backup.sh         backup do Mongo
  scripts/restore.sh        restauração (apaga o banco atual)
  scripts/load-test.sh      teste de carga do LiveKit
```

## Serviços

No Coolify não existem `caddy` (o Traefik do Coolify faz esse papel) nem `landing`, e as imagens
`api` e `web` são montadas na VPS a partir dos Dockerfiles, sem GHCR.

| Serviço | Imagem | Função | Exposição |
|---|---|---|---|
| `caddy` | `caddy:2.8-alpine` | HTTPS (Let's Encrypt) e roteamento | 80/tcp, 443/tcp, 443/udp |
| `landing` | `ghcr.io/willradoux/screen-landing` (`apps/web/Dockerfile.landing`) | a LP (nginx) | via Caddy: `APP_DOMAIN` `/`, `/index.html`, `/lp/*` |
| `web` | `ghcr.io/willradoux/screen-web` (`apps/web/Dockerfile`) | o app (nginx) | via Caddy: o resto de `APP_DOMAIN` |
| `api` | `ghcr.io/willradoux/screen-api` (`apps/api/Dockerfile`) | API, Socket.IO, bot, agendador | via Caddy: `API_DOMAIN` → `api:3000`; métricas em `9100`, só interna |
| `mongo` | `mongo:7` | banco (cache WiredTiger em 0,5 GB) | só rede interna |
| `livekit` | `livekit/livekit-server:v1.9` | SFU | via Caddy: `LIVE_DOMAIN` → `7880`; direto: `7881/tcp`, `7882/udp` |
| `redis` | `redis:7-alpine` | mensagens LiveKit ↔ Egress (sem persistência) | só rede interna |
| `egress` | `livekit/egress:v1.9` | gravação (Chrome sem tela, `SYS_ADMIN`) | só rede interna; escreve no volume `recordings` |
| `coturn` | `coturn/coturn:4.6` | TURN/STUN | rede do host: `3478` udp/tcp, relay `49152-49252/udp` |

Volumes: `mongo_data`, `recordings` (compartilhado entre `api` e `egress`), `caddy_data`,
`caddy_config`.

Decisões:

- **Prioridade de CPU para o LiveKit** (`cpu_shares: 4096`), Mongo com `512` e Egress com `256`:
  numa VPS de 1 vCPU, gravar não pode tirar CPU do vídeo.
- **LiveKit com uma porta UDP só (7882)**, em vez de uma faixa grande: firewall simples.
- **Configuração inline** (`LIVEKIT_CONFIG`, `EGRESS_CONFIG_BODY`) para usar o `.env` sem gerar
  arquivo com segredo. O webhook do LiveKit vai para `http://api:3000/api/v1/livekit/webhook`.
- **Coturn na rede do host**, faixa de relay pequena (101 portas), credencial estática do usuário
  `livekit` e IPs privados bloqueados em `denied-peer-ip`. TURN/TLS (5349 ou 443) não está ligado.
- **Sem `ports:` no Mongo, na API e no Redis**: o Docker passa por cima do ufw, então o que não é
  publicado fica fora da internet.

## Domínios

No Coolify os domínios são definidos no painel, por serviço (`web`, `api`, `livekit`), e a API
recebe `PUBLIC_API_URL`, `WEB_URL` e `LIVE_DOMAIN` pela aba de variáveis. Os hosts são os mesmos
nos dois formatos. Na tabela, os nomes do compose do Caddy:

| Variável | Exemplo | Aponta para | Serviço |
|---|---|---|---|
| `APP_DOMAIN` | `screen.exemplo.com` | IP da VPS | Caddy: LP em `/`, app no resto (`/dashboard`, `/call/<sala>`...) |
| `API_DOMAIN` | `api.screen.exemplo.com` | IP da VPS | Caddy → `api:3000` |
| `LIVE_DOMAIN` | `live.screen.exemplo.com` | IP da VPS | Caddy → `livekit:7880` |
| `TURN_DOMAIN` | `turn.screen.exemplo.com` | IP da VPS | Coturn (sem proxy) |

Todos em **somente DNS** (sem proxy da Cloudflare): o proxy (Traefik ou Caddy) precisa tirar o certificado e a mídia
e o TURN não passam por proxy HTTP. O cookie de sessão usa `SESSION_COOKIE_DOMAIN` com o
domínio-pai do app e da API (ex.: `.screen.exemplo.com`).

## Variáveis

**No Coolify:** tudo fica na aba "Environment Variables" do recurso; a lista de nomes está em
[deploy-coolify.md](deploy-coolify.md) e no próprio `infra/coolify/docker-compose.yml` (as
marcadas com `:?` são obrigatórias).

**Depois da migração:** tudo fica em **`infra/.env`** na VPS (copie de `infra/.env.example`, `chmod 600`, nunca no Git).
O compose monta as variáveis da API a partir dele: **não existe `apps/api/.env` em produção**
(esse arquivo é só para desenvolvimento).

| Variável | Descrição |
|---|---|
| `APP_DOMAIN`, `API_DOMAIN`, `LIVE_DOMAIN`, `TURN_DOMAIN` | Hosts públicos |
| `TURN_EXTERNAL_IP` | IP público da VPS (Coturn) |
| `IMAGE_REGISTRY`, `IMAGE_TAG` | De onde vêm as imagens (`ghcr.io/willradoux`, `latest` ou um commit) |
| `SESSION_COOKIE_DOMAIN`, `COOKIE_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CORS_ORIGINS` | Sessão e segredos da API |
| `MONGO_USER`, `MONGO_PASSWORD` | Usuário root do Mongo (a API usa o mesmo) |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Chaves do LiveKit (API e Egress usam as mesmas) |
| `TURN_PASSWORD` | Senha do usuário TURN `livekit` |
| `DISCORD_*`, `BOOTSTRAP_ADMIN_IDS`, `OWNER_IDS`, `ADMIN_ROLE_IDS`, `MEETING_MENTION_ROLE_ID` | Discord e quem é admin |
| `LOG_LEVEL`, `TIMEZONE`, `SESSION_TTL_DAYS`, `RECORDING_RETENTION_DAYS`... | Opcionais, com padrão no compose |

O compose calcula o resto: `PUBLIC_API_URL`, `WEB_URL`, `DISCORD_REDIRECT_URI`
(`https://API_DOMAIN/api/v1/auth/discord/callback`), `MONGODB_URI`, `LIVEKIT_URL`,
`LIVEKIT_PUBLIC_URL`, `TRUST_PROXY=1`, `METRICS_PORT=9100`. Lista completa da API em
[variaveis-de-ambiente.md](../backend/variaveis-de-ambiente.md).

O `web` e a `landing` recebem os endereços **no build** (`VITE_API_URL`, `VITE_SOCKET_URL`,
`VITE_LANDING_URL`), a partir das Variables do GitHub. Mudou um domínio: altere no `infra/.env`
**e** nas Variables, e rode o Deploy pelo botão "Run workflow".

**No Coolify, `VITE_LANDING_URL` fica VAZIO**: a LP sai do próprio `web`, em `/sobre`. Apontar
para o domínio do app fazia o `/` recarregar em loop (deslogado) ou nunca mostrar a LP (logado). O
web agora ignora um valor da mesma origem do app, mas não configure assim.

Gerar segredos:

```bash
openssl rand -hex 16      # LIVEKIT_API_KEY
openssl rand -base64 32   # LIVEKIT_API_SECRET, TOKEN_ENCRYPTION_KEY
openssl rand -hex 32      # COOKIE_SECRET
openssl rand -hex 24      # TURN_PASSWORD, MONGO_PASSWORD
```

## Firewall

`sudo bash infra/scripts/ufw.sh` libera só:

| Porta | Protocolo | Uso |
|---|---|---|
| 22 | TCP | SSH (também o do deploy) |
| 80, 443 | TCP | HTTP (ACME) e HTTPS |
| 7881 | TCP | WebRTC sobre TCP (fallback) |
| 7882 | UDP | WebRTC (mídia) |
| 3478 | UDP/TCP | STUN/TURN |
| 49152-49252 | UDP | Relay do Coturn |

Libere as mesmas portas no firewall do painel da hospedagem. O `443/udp` (HTTP/3) que o Caddy
publica não está no `ufw.sh`; sem ele o navegador usa HTTP/2 normalmente.

## Deploy

### Hoje: Coolify

O recurso do Screen no Coolify usa o Build Pack "Docker Compose" com
`infra/coolify/docker-compose.yml` (Base Directory `/`). O deploy é o **Redeploy** do painel (ou o
auto-deploy por webhook, se estiver ligado): o Coolify clona o repositório, monta `api` e `web` na
VPS e recria a stack. Montar na VPS gasta CPU da própria máquina: não faça deploy durante live.
Passo a passo, checklist e como voltar atrás: [deploy-coolify.md](deploy-coolify.md).

### Depois da migração: GitHub Actions

1. Push no `main` → **CI** (`ci.yml`): `npm audit --omit=dev --audit-level=high`, lint, format,
   typecheck, testes e build.
2. CI verde → **Deploy** (`deploy.yml`):
   - `changes`: compara com o último deploy que deu certo e decide quais imagens mudaram
     (`api`, `web`, `landing`) e se `infra/docker-compose.yml` ou `infra/caddy/` mudaram.
   - `build`: monta só as imagens que mudaram e guarda no GHCR com as tags `latest` e `<commit>`.
   - `deploy`: SSH na VPS, `git checkout <commit>` em `VPS_PATH` (padrão `/opt/screen`),
     `docker compose pull` das imagens que mudaram, `docker compose up -d --remove-orphans` e
     `caddy reload` se a infra mudou.
3. Botão "Run workflow" (`workflow_dispatch`): monta e sobe tudo.

Mudou só a LP: só o `landing` reinicia. Mudou o visual do app: só o `web`. Mudou a API: a API
reinicia, os sockets caem e voltam sozinhos, a mídia continua (está no LiveKit), mas o estado em
memória da API (tolerâncias, mãos levantadas, chat) se perde.

### Configuração no GitHub (Settings > Secrets and variables > Actions)

| Tipo | Nome | O que é |
|---|---|---|
| Variable | `APP_DOMAIN`, `API_DOMAIN` | Sem elas o Deploy pula tudo |
| Secret | `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` | Sem `VPS_HOST` as imagens são publicadas, mas a VPS não é tocada |
| Secret | `VPS_PATH` | Opcional; padrão `/opt/screen` |

### Troca do Coolify para o Caddy

Siga [migrar-do-coolify.md](migrar-do-coolify.md): snapshot, backup, pasta `/opt/screen`,
`infra/.env`, firewall, subir a stack e testar.

### Voltar uma versão (depois da migração)

Cada imagem também tem a tag do commit. Na VPS:

```bash
cd /opt/screen
IMAGE_TAG=<commit> docker compose -f infra/docker-compose.yml --env-file infra/.env up -d web
```

É manual: o Deploy não confere a saúde da API depois de subir nem volta sozinho.

### Atalho

```bash
echo 'alias screen="docker compose -f /opt/screen/infra/docker-compose.yml --env-file /opt/screen/infra/.env"' >> ~/.bashrc
```

## Observabilidade

- **Logs**: `docker compose ... logs -f api` (JSON do pino). O compose **não** configura rotação
  de log; ela depende do `/etc/docker/daemon.json` da VPS (ponto em aberto).
- **Healthchecks** no compose: `mongo` (`ping`) e `api` (`/api/v1/health`). As imagens `web` e
  `landing` têm `HEALTHCHECK` próprio em `/healthz`. `livekit`, `egress`, `redis`, `coturn` e
  `caddy` não têm.
- **Readiness**: `GET /api/v1/ready` responde 503 se o Mongo não responder.

### Métricas (Prometheus)

A API expõe métricas em `METRICS_PORT` (`9100` no compose), numa porta **interna**: o compose não
a publica e o Caddy não a encaminha. Nunca publique essa porta.

Há configuração pronta em `infra/prometheus/prometheus.yml` e alertas em
`infra/prometheus/alerts.yml` (API fora do ar, bot desconectado, 5xx acima de 5%, LiveKit sem
eventos com gente na sala, pico de falhas de login). **Mas o serviço `prometheus` não existe no
`infra/docker-compose.yml`**: hoje nada coleta essas métricas nem dispara esses alertas.

Métricas (prefixo `screem_`):

| Métrica | Tipo | O que mostra |
|---|---|---|
| `http_requests_total{method,route,status}` | contador | Requisições por rota (padrão, nunca o caminho real) e status |
| `http_request_duration_seconds{method,route}` | histograma | Duração das requisições |
| `logins_total{result}` | contador | `ok` ou o código da falha |
| `livekit_webhook_events_total{event}` | contador | Eventos do LiveKit com assinatura válida |
| `audit_actions_total{action}` | contador | Ações de moderação, reuniões e configurações |
| `scheduler_actions_total{kind}` | contador | `opened`, `reminded`, `ended` pelo agendador |
| `socket_connections` | medidor | Conexões Socket.IO abertas |
| `rooms_open{type}` | medidor | Salas abertas (`LIVE`, `MEETING`) |
| `participants_connected` | medidor | Pessoas conectadas às salas |
| `bot_ready` | medidor | `1` se o bot está conectado ao Discord |
| `process_*`, `nodejs_*` | padrão | CPU, memória, event loop, GC |

As métricas não carregam dados pessoais (há teste para isso). Faltam métricas de disco e CPU da
VPS (`node_exporter` ou painel da hospedagem) e do LiveKit (`prometheus_port`, desligado).

## Backup e restauração

> **No Coolify, `infra/scripts/backup.sh` e `restore.sh` não servem como estão:** eles chamam
> `docker compose -f infra/docker-compose.yml` e leem `infra/.env`, que não existem no Coolify.
> Lá, use o backup agendado do próprio Coolify para o Mongo ou um `docker exec <container do
> mongo> mongodump ...` (exemplo em [migrar-do-coolify.md](migrar-do-coolify.md), passo 2 do dia
> da troca).

> **Último teste de restauração: nunca executado.** Um backup que nunca foi restaurado é uma
> esperança, não um backup.

```bash
# backup (dump gzip do Mongo em BACKUP_DIR, padrão /var/backups/screem, mantém KEEP_DAYS=7)
cd /opt/screen && bash infra/scripts/backup.sh

# cron diário às 03:00 (ainda não configurado na VPS, que se saiba)
0 3 * * * cd /opt/screen && bash infra/scripts/backup.sh >> /var/log/screen-backup.log 2>&1

# restaurar: pede "sim" e APAGA o banco atual
bash infra/scripts/restore.sh /var/backups/screem/screem-AAAA-MM-DD.gz
```

Os arquivos ficam **na própria VPS**: copie para fora (outro servidor ou armazenamento externo),
senão perder a VPS é perder o backup. As gravações (volume `recordings`) não entram no backup; são
temporárias por desenho (`RECORDING_RETENTION_DAYS`).

Teste de restauração (numa máquina de teste, nunca na produção):

1. `bash infra/scripts/backup.sh` e confira que o arquivo não está vazio.
2. Suba um Mongo limpo e rode `bash infra/scripts/restore.sh <arquivo>`.
3. Confira `rooms`, `users`, `audit_logs` com `countDocuments()`.
4. Anote a data acima.

## Desenvolvimento local

```bash
cp apps/api/.env.example apps/api/.env
docker compose -f infra/docker-compose.dev.yml up -d   # Mongo (27017) + LiveKit dev (7880)
npm run dev:api
npm run dev:web
```

LiveKit dev usa `devkey` / `secret`. Sem Discord de verdade: `npm run dev:fake -w @screem/api`
(veja [desenvolvimento-local.md](../desenvolvimento-local.md)).

## Dimensionamento

Mídia consome sobretudo **banda de saída** e CPU. Contas e limites em
[capacidade.md](capacidade.md); roteiro de medição em [teste-de-carga.md](teste-de-carga.md);
teste com o Discord de verdade em [teste-real.md](teste-real.md).

| Medição | Resultado |
|---|---|
| Participantes simultâneos estáveis | _a medir_ |
| Publicadores de vídeo simultâneos | _a medir_ |
| CPU média sob carga | _a medir_ |
| Banda de saída por espectador | _a medir_ |

## Solução de problemas

| Problema | Verificar |
|---|---|
| Deploy "verde" mas nada mudou | Variables `APP_DOMAIN`/`API_DOMAIN` e Secret `VPS_HOST` no GitHub; log do job `changes` |
| `docker compose pull` falha na VPS | Pacotes do GHCR privados: torne públicos ou faça `docker login ghcr.io` |
| Caddy não emite certificado | DNS certo, portas 80/443 livres (Coolify parado), sem proxy da Cloudflare |
| Cookie não chega | `SESSION_COOKIE_DOMAIN`, HTTPS, app e API no mesmo domínio-pai, `CORS_ORIGINS` |
| Socket não conecta | Caddy repassa WebSocket por padrão; `withCredentials`; CORS |
| Conecta no LiveKit mas sem mídia | UDP 7882 aberto na VPS **e** no painel; `TURN_EXTERNAL_IP`; testar em 4G |
| Mídia só funciona em algumas redes | TURN: 3478 aberto, `TURN_PASSWORD` igual no Coturn e no LiveKit |
| API não sobe | `docker compose logs api`; variáveis do `infra/.env`; Mongo "healthy" |
| Bot não vê voz | Intent `GuildVoiceStates` e "View Channels" na categoria |
| Embed duplicado | `announceMessageId` não gravado; logs da reconciliação |
