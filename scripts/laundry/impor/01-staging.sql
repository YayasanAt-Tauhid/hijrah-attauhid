-- Skema sementara berisi salinan mentah data aplikasi Laundry lama (Supabase).
-- Diisi oleh salin-dari-laundry-lama.sh, dipakai 02-impor.sql, dihapus setelah impor diverifikasi.
DROP SCHEMA IF EXISTS laundry_lama CASCADE;
CREATE SCHEMA laundry_lama;
REVOKE ALL ON SCHEMA laundry_lama FROM PUBLIC;

CREATE TABLE laundry_lama.students (
  id uuid PRIMARY KEY, parent_id uuid, name text, class text, nik text, is_active boolean,
  created_at timestamptz, student_code text);
CREATE TABLE laundry_lama.laundry_partners (
  id uuid PRIMARY KEY, name text, phone text, address text, is_active boolean, created_at timestamptz);
CREATE TABLE laundry_lama.laundry_orders (
  id uuid PRIMARY KEY, student_id uuid, partner_id uuid, category text, weight_kg numeric, item_count integer,
  price_per_unit integer, total_price integer, yayasan_share integer, vendor_share integer, status text,
  rejection_reason text, approved_at timestamptz, paid_at timestamptz, midtrans_order_id text, notes text,
  created_at timestamptz, updated_at timestamptz, laundry_date date, admin_fee numeric, payment_method text,
  paid_amount integer, change_amount integer, wadiah_used integer, rounding_applied integer);
CREATE TABLE laundry_lama.student_wadiah_balance (
  student_id uuid PRIMARY KEY, balance integer, total_deposited integer, total_used integer, total_sedekah integer,
  last_transaction_at timestamptz);
CREATE TABLE laundry_lama.wadiah_transactions (
  id uuid PRIMARY KEY, student_id uuid, transaction_type text, amount integer, balance_before integer,
  balance_after integer, order_id uuid, notes text, created_at timestamptz);
CREATE TABLE laundry_lama.partner_settlements (
  id uuid PRIMARY KEY, partner_id uuid, period_start date, cutoff_date date, order_share_total integer,
  correction_adjustment integer, net_amount integer, order_count integer, payment_method text, note text,
  paid_at timestamptz);
CREATE TABLE laundry_lama.partner_settlement_lines (
  id uuid PRIMARY KEY, settlement_id uuid, partner_id uuid, source_type text, source_id uuid, amount integer);
