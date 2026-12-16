# Changelog

Todas as mudanças relevantes do Screen ficam aqui.
Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).
Versionamento: [SemVer](https://semver.org/lang/pt-BR/).

## [Não lançado]

### Corrigido

- "Tentar de novo", quando a conexão com a sala de vídeo falha, agora entra na sala de novo de
  verdade. Antes ele só voltava para a tela de entrada e era preciso clicar em "Entrar na sala"
  outra vez.

### Alterado

- A tela de login mostra quantas pessoas estão na voz e quantas salas estão ao vivo agora, no lugar
  da call de exemplo. São só números: nenhum nome ou foto aparece para quem não entrou.
- A apresentação (/sobre) não usa mais nomes de pessoas da comunidade nas cenas de exemplo.
- Atualizações de dependências: Node 22.24 e nginx 1.31 nas imagens, eslint 10, livekit-client
  2.26.3, livekit-server-sdk 2.20.2 e mongoose 9.13.4, entre outras.

### Corrigido

- As câmeras não ficam mais achatadas no mosaico, na área grande com tela compartilhada nem nos
  fixados: todo quadro fica em 16:9, do maior tamanho que cabe, e a grade fica centralizada (num
  monitor largo, sobra borda dos lados em vez de cortar o vídeo em cima e embaixo). A tela
  compartilhada aparece inteira, e a câmera de celular em pé aparece inteira com fundo, em vez de
  virar uma faixa do rosto.

## [0.4.2] - 2026-12-14

### Corrigido

- Salas não parecem mais cheias, nem reuniões ficam sem encerrar, por causa de gente que já tinha
  saído: o Screen confere quem ainda está conectado e tira quem ficou para trás.
- O canal AFK do servidor não vira mais live nem aparece na lista de calls.
- O total de pessoas na voz fica certo em canais com mais de 30 pessoas (antes parava nos avatares
  que apareciam).
- Os números do painel agora dizem o que contam: "na voz" é quem está no canal de voz do Discord e
  "assistindo" é quem está dentro da sala no Screen. O limite da sala só aparece quando ela está
  perto de lotar.
- O guia de recursos e a LP mostram "Voltar para as salas" e "Abrir o Screen" para quem já está
  logado, em vez de "Entrar".
- O título do guia de recursos não fica mais colado no topo da página.
- Ao reiniciar, o servidor não fica mais preso se o desligamento travar: encerra em até 10 s.

### Alterado

- Atualizações automáticas de dependências agrupam só as versões menores e correções; as
  atualizações grandes vêm separadas.
- As actions do CI e do deploy passam a rodar no Node 24.

## [0.4.1] - 2026-12-12

### Corrigido

- No Mosaico, quem compartilha a tela fica com a área grande do palco e as outras pessoas numa
  coluna ao lado (no celular, embaixo). Antes a tela virava um quadro do mesmo tamanho dos avatares
  e chegava borrada (o vídeo vem na resolução do tamanho do quadro). O palco não mede mais a tela
  para montar a grade, então não pisca quando entra ou sai gente.
- Quem está só no áudio, com vídeo ou tela no palco, aparece num quadro compacto (avatar, nome e
  microfone) em vez de um quadro enorme com o avatar no meio.
- No Automático, sem nenhuma câmera ou tela ligada, fica o mosaico de avatares (antes um avatar
  gigante trocava a cada pessoa que falava).
- No celular, o card "Só ouvindo" de salas grandes fica legível (rostos menores em cima, texto sem
  quebrar palavra) e não faz mais a página rolar para o lado.
- "Conhecer o Screen" e a página de apresentação não recarregam mais sem parar nem levam para o
  painel por engano.
- Depois de muitas tentativas, ou numa rede compartilhada com muita gente, entrar na call não dá
  mais "Algo deu errado": aparece uma mensagem clara pedindo para esperar uns segundos, e o limite
  passa a contar por pessoa logada, não por rede.
- Quem já está na call não cai mais numa tela de erro quando o servidor reinicia; e, se a conexão
  cair de vez, a chamada é encerrada de verdade em vez de ficar parada.
- Quando a entrada é recusada (você saiu do canal de voz, a sala lotou), aparece a tela de espera
  com o motivo em vez de uma tela de erro.
- Logo depois que o Screen reinicia, enquanto ainda conecta ao Discord, a sala avisa que está
  iniciando e pede para tentar de novo em instantes.
- Abrir a sala com o login do Discord perto de expirar não desloga mais.
- Uma live que acabou de esvaziar não entra mais em espera bem na hora em que alguém está
  entrando.
- Quando a rede (VPN, firewall da empresa) bloqueia o vídeo, a mensagem explica o motivo em vez de
  um erro genérico.

## [0.4.0] - 2026-12-04

### Adicionado

- Barra de controles da call pode ser minimizada: vira um botãozinho no canto que mostra o
  microfone, o som da sala e o que você está transmitindo, e traz a barra de volta com um toque. A
  escolha fica salva para a próxima vez.
- Transmitir pelo celular: quando o navegador do celular deixa compartilhar a tela, ele usa a tela;
  quando não deixa, o botão vira "Transmitir com a câmera", com a traseira de começo e um botão
  para trocar para a frontal.
- Quem assiste vê "Transmissão de Fulano" em destaque quando alguém transmite com a câmera do
  celular.

### Corrigido

- Botões de cada quadro da call só aparecem ao passar o mouse ou com o foco, e não se sobrepõem.
- Com o chat aberto, a faixa de miniaturas cabe no palco em vez de cortar o último quadro.
- Nomes legíveis nas miniaturas do celular (aparece o primeiro nome).
- Rótulo do gráfico de tempo conectado nas estatísticas não fica mais escondido atrás das barras.
- Ao entrar na sala, o palco mostra a pessoa ou "Carregando a tela" em vez de ficar preto.
- A coluna do servidor mostra um esboço das calls enquanto carrega, sem salto na tela.

### Alterado

- A LP mostra nomes de exemplo na call de demonstração, em vez dos apelidos do servidor.
- Licença MIT no nome de Willian Figueiredo.

### Documentação

- README novo, apresentando o projeto, com prints e GIF.
- Modelos para abrir issue (bug e funcionalidade) e pull request.
- Link quebrado da arquitetura (cookies e CORS) corrigido.

## [0.3.1] - 2026-12-03

### Corrigido

- Barra de cima do celular escurece junto com a gaveta aberta; o X continua por cima e fecha.
- Imagens do banner do início baixam uma de cada vez, em vez de três juntas.
- Banner do início e coluna do servidor usam a mesma busca das calls: mostram sempre o mesmo
  e a VPS recebe metade dos pedidos.
- Início não mostra "0 pessoas em call" quando as calls ainda não carregaram ou falharam.
- Aviso de opção depreciada do mongoose 9 enchendo o log da API.

### Segurança

- Dependências de produção atualizadas (cookie 2, express-rate-limit 8, mongoose 9, pino 10,
  pino-http 11, LiveKit e fontes).
- socket.io/engine.io e ws atualizados, fechando os alertas altos do `npm audit` de produção.

## [0.3.0] - 2026-12-03

### Adicionado

- Bloco de salas ativas na coluna do servidor, com quantas pessoas estão em cada sala.
- Aviso quando a call é aberta em outro aparelho com a mesma conta ("Você entrou nessa call em
  outro aparelho"), com o botão para trazer a call de volta, no lugar do "Conexão perdida".

### Corrigido

- Canais na mesma ordem do Discord.
- Coluna do servidor e início tentam de novo sozinhos quando a busca falha (2 s, 4 s, 8 s, com
  respeito ao `Retry-After`), em vez de ficar parados no erro até clicar em "Atualizar". A
  coluna avisa "Tentando de novo…" em vez de ficar em "Carregando…".
- Menu da pessoa abre e fecha no mesmo clique da foto.
- Cor da barra do navegador no tema Clássico (vinha como `undefined` ao recarregar a página).
- Banner do início começa sempre na primeira cena ao trocar de tema, e só baixa as outras depois.
- Botões do banner do início não colam mais na borda direita no celular.
- X da gaveta do celular fica por cima do fundo escuro e recebe o toque.
- Contraste do "Admin geral" no modo claro (4,21:1 para 6,9:1).
- Volume no menu da pessoa ("100%") não passa mais da borda do menu.
- Botão de tema relê o tema salvo ao abrir, em vez de mostrar o valor velho.

## [0.2.0] - 2026-11-30

### Adicionado

- Nova interface no estilo Discord: barra de ícones das seções, coluna do servidor Acelera DEV
  com as calls de voz e quem está em cada uma, próximas reuniões e atalho para a administração.
- Início com cabeçalho de boas-vindas (gente em call, salas ao vivo, próxima reunião) e dicas da
  chamada.
- Ilustrações em pixel art por tema no cabeçalho do início.
- Checklist de deploy no Coolify (`docs/infra/deploy-coolify.md`) e ADR 001, que registra a
  decisão de lançar no Coolify agora e migrar para Caddy + GitHub Actions depois.
- Raio-x da arquitetura e da infra batendo com o código.

### Alterado

- Gaveta do celular separa a navegação do servidor, e a onda de quem fala ganha contraste no tema
  claro. As animações novas desligam com `data-motion='off'` e `prefers-reduced-motion`.
- No Coolify, o `/` leva à LP em `/sobre` (não há container da LP nesse compose); a explicação
  e o `TRUST_PROXY` estão documentados.
- O compose do Coolify volta a ser o oficial do lançamento.

### Corrigido

- A API recusa, em produção, os segredos de exemplo do `.env.example`.

## [0.1.0]

Estado de `db3cb68` (publicado no GitHub).

- Login com Discord, lives ligadas à voz, reuniões agendadas, moderação, painel de administração,
  gravações, efeitos, mãos levantadas, QR e PWA.
- Endereços `/dashboard` (salas) e `/call/<sala>` (chamada), com a LP no `/`. O link antigo
  `/r/<sala>` continua funcionando.
- Chat da sala com enquete fixada, modo lento, indicador de digitação e lixeira; no modo live a
  plateia espera 5 s para mandar mensagem.
- Admins gerais (`OWNER_IDS`) moderam qualquer pessoa e controlam o chat.
- Palco para reuniões grandes (até 500 pessoas por sala), fixar várias câmeras e telas, tela
  cheia com miniaturas, som por pessoa, redução de ruído e menu da pessoa no palco.
- Temas que mudam a estética inteira e a LP em forma de TV com controle remoto.
- `/screen` no Discord para qualquer membro.
- Modo de desenvolvimento com Discord de mentira (`npm run dev:fake`) e testes de ponta a ponta
  com Playwright (`npm run e2e`).
- Infra preparada para depois do lançamento (ainda não em uso): compose com Caddy, LP em
  container próprio e deploy pelo GitHub Actions com imagens no GHCR.

[Não lançado]: https://github.com/willradoux/Screen/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/willradoux/Screen/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/willradoux/Screen/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/willradoux/Screen/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/willradoux/Screen/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/willradoux/Screen/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/willradoux/Screen/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/willradoux/Screen/releases/tag/v0.1.0
