#!/usr/bin/env bash
# Testa scripts/deploy-services.sh: arquivos que mudaram -> serviços que sobem no deploy.
#   bash scripts/deploy-services.test.sh
set -uo pipefail

script="$(dirname "$0")/deploy-services.sh"
fails=0

check() {
  local name="$1" expected="$2" input="$3" got
  got=$(printf '%b' "$input" | bash "$script")
  if [ "$got" = "$expected" ]; then
    echo "ok   - $name"
  else
    echo "FAIL - $name: esperava '$expected', veio '$got'"
    fails=$((fails + 1))
  fi
}

check "só web" "web" 'apps/web/src/App.tsx\napps/web/src/styles/premium.css'
check "só api" "api" 'apps/api/src/server.ts'
check "só docs" "" 'docs/README.md\nCHANGELOG.md\nREADME.md'
check "nada mudou" "" ''
check "lockfile" "api web" 'package-lock.json'
check "package.json da raiz" "api web" 'package.json'
check "packages/shared" "api web" 'packages/shared/src/index.ts'
check "tsconfig.base.json" "api web" 'tsconfig.base.json'
check ".dockerignore" "api web" '.dockerignore'
check "deploy.yml sozinho não sobe nada" "" '.github/workflows/deploy.yml'
check "ci.yml não sobe nada" "" '.github/workflows/ci.yml'
check "apps/web/package.json (o Dockerfile da api copia)" "api web" 'apps/web/package.json'
check "apps/api/package.json (o Dockerfile do web copia)" "api web" 'apps/api/package.json'
check "web e docs" "web" 'docs/x.md\napps/web/index.html'
check "api e web" "api web" 'apps/web/index.html\napps/api/src/app.ts'
check "caminho parecido não conta" "" 'docs/apps/web/x.md\nsrc/packages/y.ts'

if [ "$fails" -gt 0 ]; then
  echo "$fails caso(s) falharam"
  exit 1
fi
echo "todos os casos passaram"
