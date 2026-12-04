#!/usr/bin/env bash
# Jalankan impor (02-impor.sql + 03-rekonsiliasi.sql) ke DB target.
#   MODE=dry   → seluruh impor lalu ROLLBACK (default)
#   MODE=apply → COMMIT
# Contoh: PG_CONTAINER=rustbase-clone-postgres-1 PG_DB=proj_xxx MODE=dry \
#   DISETOR='{"<id Adan>":"2026-11-15","<id Jasmin>":"2026-11-29"}' DISETOR_LAINNYA=2026-11-30 \
#   DISETOR_DIBAYAR=2026-12-02 bash impor.sh
set -euo pipefail
cd "$(dirname "$0")"
: "${PG_CONTAINER:?}" "${PG_DB:?}" "${DISETOR:?}" "${DISETOR_LAINNYA:?}" "${DISETOR_DIBAYAR:?}"
MODE="${MODE:-dry}"
akhir=ROLLBACK; [ "$MODE" = apply ] && akhir=COMMIT
sed -e '/^\\ir 03-rekonsiliasi.sql/{r 03-rekonsiliasi.sql' -e 'd}' -e "s/^COMMIT;\$/$akhir;/" 02-impor.sql |
  docker exec -i "$PG_CONTAINER" psql -U rustbase -d "$PG_DB" -X -q -v ON_ERROR_STOP=1 -v disetor="$DISETOR" -v disetor_lainnya="$DISETOR_LAINNYA" -v disetor_dibayar="$DISETOR_DIBAYAR" -P pager=off
echo "selesai: $akhir"
