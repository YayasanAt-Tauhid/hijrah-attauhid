-- Impor data aplikasi Laundry lama dari skema laundry_lama ke tabel laundry_* Hijrah.
-- Jalankan sekali, setelah migrasi 20261204090000_modul_laundry.sql dan salin-dari-laundry-lama.sh:
--   lewat impor.sh (variabel psql):
--   disetor          JSON {"<id mitra>":"YYYY-MM-DD", ...}: order disetujui mitra itu dengan tanggal
--                    laundry s.d. tanggal tsb SUDAH dibayarkan ke mitra di luar aplikasi (manual bendahara).
--   disetor_lainnya  tanggal yang sama untuk mitra yang tidak disebut di JSON.
--   disetor_dibayar  tanggal pembayaran terakhir ke mitra (dicatat sebagai tanggal setoran lama).
-- Semua dalam satu transaksi; diakhiri ringkasan rekonsiliasi (03-rekonsiliasi.sql).
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '10s';
SELECT set_config('laundry.bypass', 'on', true);
SELECT set_config('laundry.disetor', :'disetor', true);
SELECT set_config('laundry.disetor_lainnya', :'disetor_lainnya', true);
SELECT set_config('laundry.disetor_dibayar', :'disetor_dibayar', true);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.laundry_orders WHERE legacy_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.laundry_student_map) THEN
    RAISE EXCEPTION 'Data Laundry lama sudah pernah diimpor';
  END IF;
END $$;

-- 1. Peta siswa: NIK 16 digit yang cocok tepat satu siswa Hijrah.
INSERT INTO public.laundry_student_map (legacy_student_id, siswa_id, legacy_name, legacy_class, legacy_nik, match_method, matched_at)
SELECT s.id, m.siswa_id, s.name, s.class, s.nik,
       CASE WHEN m.siswa_id IS NOT NULL THEN 'nik' END,
       CASE WHEN m.siswa_id IS NOT NULL THEN now() END
FROM laundry_lama.students s
LEFT JOIN LATERAL (
  SELECT min(d.siswa_id::text)::uuid AS siswa_id
  FROM public.siswa_detail d
  WHERE length(regexp_replace(COALESCE(s.nik, ''), '[^0-9]', '', 'g')) = 16
    AND regexp_replace(d.nik, '[^0-9]', '', 'g') = regexp_replace(s.nik, '[^0-9]', '', 'g')
  HAVING count(*) = 1
) m ON true;

-- 2. Mitra (id sama dengan aplikasi lama; akun mitra dibuat baru di Hijrah lalu dihubungkan).
INSERT INTO public.laundry_partners (id, name, phone, address, is_active, legacy_id, created_at)
SELECT id, name, phone, address, COALESCE(is_active, true), id, COALESCE(created_at, now())
FROM laundry_lama.laundry_partners;

-- 3. Order. Sesi Midtrans aplikasi lama tidak dibawa: MENUNGGU_PEMBAYARAN kembali jadi tagihan biasa.
INSERT INTO public.laundry_orders (
  id, legacy_id, student_id, legacy_student_id, partner_id, staff_id, category, weight_kg, item_count,
  price_per_unit, total_price, yayasan_share, vendor_share, laundry_date, notes, class_snapshot, status,
  approved_at, rejection_reason, paid_at, payment_method, paid_amount, change_amount, rounding_applied,
  wadiah_used, admin_fee, midtrans_order_id, created_at, updated_at)
SELECT o.id, o.id, sm.siswa_id, o.student_id, o.partner_id, NULL, o.category, o.weight_kg, o.item_count,
  o.price_per_unit, o.total_price, o.yayasan_share, o.vendor_share,
  COALESCE(o.laundry_date, (o.created_at AT TIME ZONE 'Asia/Jakarta')::date),
  NULLIF(concat_ws(' · ', NULLIF(o.notes, ''),
    CASE WHEN o.status = 'MENUNGGU_PEMBAYARAN' AND o.midtrans_order_id IS NOT NULL
         THEN 'Midtrans lama ' || o.midtrans_order_id END), ''),
  s.class,
  CASE WHEN o.status = 'MENUNGGU_PEMBAYARAN' THEN 'DISETUJUI_MITRA' ELSE o.status END,
  o.approved_at, o.rejection_reason, o.paid_at,
  CASE o.payment_method WHEN 'cash' THEN 'tunai' WHEN 'bank_transfer' THEN 'transfer' ELSE o.payment_method END,
  o.paid_amount, o.change_amount, o.rounding_applied,
  -- wadiah_used lama tidak andal untuk bayar gabungan (tercatat total gabungan di tiap order):
  -- order lunas memakai jumlah transaksi Wadiah "payment" per order, dibatasi nilai order.
  CASE WHEN o.status IN ('DIBAYAR','SELESAI')
       THEN LEAST(o.total_price, COALESCE((SELECT sum(t.amount) FROM laundry_lama.wadiah_transactions t
                                           WHERE t.order_id = o.id AND t.transaction_type = 'payment'), 0))
       ELSE LEAST(o.total_price, COALESCE(o.wadiah_used, 0)) END,
  round(COALESCE(o.admin_fee, 0))::int,
  CASE WHEN o.status IN ('DIBAYAR','SELESAI') THEN o.midtrans_order_id END,
  o.created_at, COALESCE(o.updated_at, o.created_at)
FROM laundry_lama.laundry_orders o
JOIN laundry_lama.students s ON s.id = o.student_id
JOIN public.laundry_student_map sm ON sm.legacy_student_id = o.student_id;

-- 4. Saldo Wadiah siswa yang sudah terpetakan. Siswa yang belum terpetakan: saldonya
--    dipindah otomatis saat dipetakan manual (laundry_map_legacy_student).
INSERT INTO public.laundry_wadiah_balances (student_id, balance, total_deposited, total_used, total_sedekah, last_transaction_at)
SELECT sm.siswa_id, sum(b.balance), sum(b.total_deposited), sum(b.total_used), sum(b.total_sedekah), max(b.last_transaction_at)
FROM laundry_lama.student_wadiah_balance b
JOIN public.laundry_student_map sm ON sm.legacy_student_id = b.student_id
WHERE sm.siswa_id IS NOT NULL
GROUP BY sm.siswa_id;

-- 5. Riwayat transaksi Wadiah (nominal sesuai data lama; penyesuaian bisa bertanda minus).
INSERT INTO public.laundry_wadiah_transactions (
  id, legacy_id, student_id, legacy_student_id, transaction_type, amount, balance_before, balance_after,
  order_id, notes, created_at)
SELECT t.id, t.id, sm.siswa_id, t.student_id, t.transaction_type, t.amount, t.balance_before, t.balance_after,
  t.order_id, t.notes, t.created_at
FROM laundry_lama.wadiah_transactions t
JOIN public.laundry_student_map sm ON sm.legacy_student_id = t.student_id;

-- 6a. Setoran mitra yang tercatat di aplikasi lama.
INSERT INTO public.laundry_partner_settlements (id, partner_id, period_start, period_end, order_count,
  vendor_share_total, adjustment, amount_paid, paid_on, notes, is_legacy, created_at)
SELECT ps.id, ps.partner_id, ps.period_start, ps.cutoff_date, COALESCE(ps.order_count, 0),
  ps.order_share_total, ps.net_amount - ps.order_share_total, ps.net_amount,
  COALESCE((ps.paid_at AT TIME ZONE 'Asia/Jakarta')::date, ps.cutoff_date),
  NULLIF(concat_ws(' · ', NULLIF(ps.note, ''), ps.payment_method), ''), true, COALESCE(ps.paid_at, now())
FROM laundry_lama.partner_settlements ps;

INSERT INTO public.laundry_partner_settlement_lines (settlement_id, order_id, vendor_share)
SELECT l.settlement_id, o.id, o.vendor_share
FROM laundry_lama.partner_settlement_lines l
JOIN public.laundry_orders o ON o.id = l.source_id
WHERE l.source_type = 'order'
ON CONFLICT (order_id) DO NOTHING;

-- 6b. Order disetujui mitra (lunas maupun belum dibayar orang tua) s.d. disetor_sampai yang belum ada
--     di setoran: dianggap sudah dibayar ke mitra di luar aplikasi (jurnal manual bendahara 5820).
--     Aplikasi lama menyetor bagian mitra sejak order disetujui (bukan sejak dibayar orang tua),
--     jadi order yang belum dibayar pun ikut, agar tidak dibayar dua kali ke mitra. Satu baris per mitra.
CREATE TEMP TABLE _setor_lama ON COMMIT DROP AS
SELECT o.partner_id, o.id AS order_id, o.vendor_share, o.laundry_date, c.sampai
FROM public.laundry_orders o
CROSS JOIN LATERAL (SELECT COALESCE((current_setting('laundry.disetor')::jsonb ->> o.partner_id::text)::date,
                                    current_setting('laundry.disetor_lainnya')::date) AS sampai) c
WHERE o.legacy_id IS NOT NULL AND o.status IN ('DIBAYAR','SELESAI','DISETUJUI_MITRA')
  AND o.laundry_date <= c.sampai
  AND NOT EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = o.id);

CREATE TEMP TABLE _setor_lama_kepala ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, partner_id, min(laundry_date) AS mulai, max(sampai) AS sampai,
       count(*) AS n, sum(vendor_share) AS total
FROM _setor_lama GROUP BY partner_id;

INSERT INTO public.laundry_partner_settlements (id, partner_id, period_start, period_end, order_count,
  vendor_share_total, adjustment, amount_paid, paid_on, notes, is_legacy)
SELECT id, partner_id, mulai, sampai, n, total, 0, total,
  LEAST(current_setting('laundry.disetor_dibayar')::date, now()::date),
  'Dibayar di luar aplikasi lama (jurnal manual bendahara), dicatat saat pindah ke Hijrah', true
FROM _setor_lama_kepala;

INSERT INTO public.laundry_partner_settlement_lines (settlement_id, order_id, vendor_share)
SELECT k.id, x.order_id, x.vendor_share
FROM _setor_lama x JOIN _setor_lama_kepala k ON k.partner_id = x.partner_id;

SELECT set_config('laundry.bypass', 'off', true);

\ir 03-rekonsiliasi.sql

COMMIT;
