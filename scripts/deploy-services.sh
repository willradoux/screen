#!/usr/bin/env bash
# Quais serviços sobem no deploy, pelos arquivos que mudaram (usado pelo .github/workflows/deploy.yml).
#
# Entrada: a lista de arquivos (um por linha) no stdin, como sai do `git diff --name-only`.
# Saída: "api", "web", "api web" ou vazio (só docs/testes: nada para subir).
#
#   git diff --name-only "$base" "$sha" | scripts/deploy-services.sh
#
# Teste: scripts/deploy-services.test.sh (roda no CI).
set -euo pipefail

files=$(cat)
# Here-string (não pipe): com pipefail, o grep -q saindo cedo daria SIGPIPE no printf.
has() { grep -Eq "$1" <<<"$files"; }

api=0
web=0
# Comum aos dois: dependências, pacotes compartilhados e config de build.
# O deploy.yml sozinho não sobe nada: mudar o pipeline não é motivo pra reiniciar a api.
if has '^(package(-lock)?\.json|packages/|tsconfig\.base\.json|\.dockerignore)'; then
  api=1
  web=1
fi
# Cada Dockerfile copia o package.json do outro app (workspaces do npm).
if has '^apps/api/'; then api=1; fi
if has '^apps/web/package\.json'; then api=1; fi
if has '^apps/web/'; then web=1; fi
if has '^apps/api/package\.json'; then web=1; fi

services=""
if [ "$api" = 1 ]; then services="api"; fi
if [ "$web" = 1 ]; then services="${services:+$services }web"; fi
echo "$services"
