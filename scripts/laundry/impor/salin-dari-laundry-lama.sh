#!/usr/bin/env bash
# Salin data mentah aplikasi Laundry lama (Supabase) ke skema laundry_lama di DB target.
# Pemakaian (di host DB target):
#   SRC_DB_URL_FILE=~/.laundry-src-url  PG_CONTAINER=rustbase-clone-postgres-1  PG_DB=proj_xxx \
#     bash scripts/laundry/impor/salin-dari-laundry-lama.sh
# SRC_DB_URL_FILE berisi satu baris URL postgres akun baca-saja (chmod 600). URL tidak pernah dicetak.
set -euo pipefail
cd "$(dirname "$0")"
: "${SRC_DB_URL_FILE:?}" "${PG_CONTAINER:?}" "${PG_DB:?}"
SRC_URL="$(head -n1 "$SRC_DB_URL_FILE")"
tgt() { docker exec -i "$PG_CONTAINER" psql -U rustbase -d "$PG_DB" -X -q -v ON_ERROR_STOP=1 "$@"; }
src() { docker exec -i -e PGURL="$SRC_URL" "$PG_CONTAINER" sh -c 'psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -c "$1"' _ "$1"; }

tgt < 01-staging.sql

copy() { # tabel_target  kolom  query_sumber
  src "\\copy ($3) TO STDOUT WITH (FORMAT csv)" | tgt -c "\\copy laundry_lama.$1 ($2) FROM STDIN WITH (FORMAT csv)"
  echo "$1: $(tgt -Atc "select count(*) from laundry_lama.$1")"
}

copy students "id,parent_id,name,class,nik,is_active,created_at,student_code" \
  "select id,parent_id,name,class,nik,is_active,created_at,student_code from public.students"
copy laundry_partners "id,name,phone,address,is_active,created_at" \
  "select id,name,phone,address,is_active,created_at from public.laundry_partners"
copy laundry_orders "id,student_id,partner_id,category,weight_kg,item_count,price_per_unit,total_price,yayasan_share,vendor_share,status,rejection_reason,approved_at,paid_at,midtrans_order_id,notes,created_at,updated_at,laundry_date,admin_fee,payment_method,paid_amount,change_amount,wadiah_used,rounding_applied" \
  "select id,student_id,partner_id,category::text,weight_kg,item_count,price_per_unit,total_price,yayasan_share,vendor_share,status::text,rejection_reason,approved_at,paid_at,midtrans_order_id,notes,created_at,updated_at,laundry_date,admin_fee,payment_method,paid_amount,change_amount,wadiah_used,rounding_applied from public.laundry_orders"
copy student_wadiah_balance "student_id,balance,total_deposited,total_used,total_sedekah,last_transaction_at" \
  "select student_id,balance,total_deposited,total_used,total_sedekah,last_transaction_at from public.student_wadiah_balance"
copy wadiah_transactions "id,student_id,transaction_type,amount,balance_before,balance_after,order_id,notes,created_at" \
  "select id,student_id,transaction_type::text,amount,balance_before,balance_after,order_id,notes,created_at from public.wadiah_transactions"
copy partner_settlements "id,partner_id,period_start,cutoff_date,order_share_total,correction_adjustment,net_amount,order_count,payment_method,note,paid_at" \
  "select id,partner_id,period_start,cutoff_date,order_share_total,correction_adjustment,net_amount,order_count,payment_method,note,paid_at from public.partner_settlements"
copy partner_settlement_lines "id,settlement_id,partner_id,source_type,source_id,amount" \
  "select id,settlement_id,partner_id,source_type,source_id,amount from public.partner_settlement_lines"
