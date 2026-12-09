#!/usr/bin/env bash
# Aplica na base de dados as migrações de supabase/migrations que ainda não foram aplicadas.
#
# Porque não `supabase db push`: o projeto Supabase é partilhado com outra app, cujas
# migrações estão no histórico remoto mas não neste repositório, e as da Homi foram lá
# registadas com outras versões. O `db push` recusaria correr (ou tentaria reaplicar tudo).
# Por isso a Homi guarda o seu próprio registo em casa_admin.migrations (nome do ficheiro
# + sha256), num schema que a API do Supabase não expõe.
#
# Regras:
#  - cada ficheiro corre numa transação, junto com o seu registo: ou entra tudo ou nada;
#  - um ficheiro já aplicado que tenha sido alterado faz falhar o deploy (as migrações
#    não se editam depois de aplicadas; cria-se uma nova);
#  - corre por ordem do nome do ficheiro (o prefixo é a data).
#
# Uso: SUPABASE_DB_URL=postgresql://... scripts/migrate.sh [--dry-run]

set -euo pipefail

: "${SUPABASE_DB_URL:?falta SUPABASE_DB_URL}"
DRY_RUN=false
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=true

DIR="$(cd "$(dirname "$0")/../supabase/migrations" && pwd)"
PSQL=(psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

"${PSQL[@]}" <<'SQL'
set client_min_messages = warning;
create schema if not exists casa_admin;
revoke all on schema casa_admin from public, anon, authenticated;
create table if not exists casa_admin.migrations (
  filename text primary key,
  sha256 text not null,
  applied_at timestamptz not null default now()
);
SQL

declare -A applied
while IFS='|' read -r name sum; do
  [[ -n "$name" ]] && applied["$name"]="$sum"
done < <("${PSQL[@]}" -At -c "select filename || '|' || sha256 from casa_admin.migrations")

pending=0
changed=0
for file in "$DIR"/*.sql; do
  name="$(basename "$file")"
  sum="$(sha256sum "$file" | cut -d' ' -f1)"

  if [[ -n "${applied[$name]:-}" ]]; then
    if [[ "${applied[$name]}" != "$sum" ]]; then
      echo "::error file=supabase/migrations/$name::Migração já aplicada foi alterada. Não se editam migrações aplicadas: cria uma nova."
      changed=$((changed + 1))
    fi
    continue
  fi

  pending=$((pending + 1))
  if $DRY_RUN; then
    echo "por aplicar: $name"
    continue
  fi

  echo "a aplicar: $name"
  "${PSQL[@]}" --single-transaction \
    -f "$file" \
    -c "insert into casa_admin.migrations (filename, sha256) values ('$name', '$sum')"
done

if (( changed > 0 )); then
  exit 1
fi
if (( pending == 0 )); then
  echo "Base de dados em dia: nenhuma migração por aplicar."
elif $DRY_RUN; then
  echo "$pending migração(ões) por aplicar."
else
  echo "$pending migração(ões) aplicada(s)."
fi
