-- Uji perilaku migrasi modul Laundry. Jalankan SETELAH migrasi di dalam transaksi
-- yang sama lalu ROLLBACK, contoh:
--   (echo 'BEGIN;'; cat supabase/migrations/20261204090000_modul_laundry.sql \
--    scripts/laundry/uji-migrasi-laundry.sql; echo 'ROLLBACK;') | psql -v ON_ERROR_STOP=1 ...
-- Tidak menyimpan apa pun bila diakhiri ROLLBACK.

CREATE TEMP TABLE uji_ctx (k text PRIMARY KEY, v text);
GRANT ALL ON uji_ctx TO PUBLIC;

DO $$
DECLARE
  v_admin uuid; v_siswa uuid; v_ortu uuid; v_siswa2 uuid;
BEGIN
  SELECT id INTO v_admin FROM users_profile WHERE role = 'admin' AND COALESCE(aktif, true) LIMIT 1;
  SELECT os.user_id, os.siswa_id INTO v_ortu, v_siswa FROM ortu_siswa os
    JOIN siswa s ON s.id = os.siswa_id WHERE s.status = 'aktif' LIMIT 1;
  SELECT s.id INTO v_siswa2 FROM siswa s WHERE s.status = 'aktif'
    AND NOT EXISTS (SELECT 1 FROM ortu_siswa os WHERE os.siswa_id = s.id AND os.user_id = v_ortu) LIMIT 1;
  ASSERT v_admin IS NOT NULL AND v_siswa IS NOT NULL AND v_ortu IS NOT NULL AND v_siswa2 IS NOT NULL, 'data uji dasar';
  INSERT INTO uji_ctx VALUES ('admin', v_admin), ('siswa', v_siswa), ('ortu', v_ortu), ('siswa2', v_siswa2);
  UPDATE laundry_settings SET journal_start_date = (now() AT TIME ZONE 'Asia/Jakarta')::date - 1;
  INSERT INTO laundry_partners (name) VALUES ('Mitra Uji') ;
END $$;

-- 1. Admin membuat order lewat REST (peran authenticated): harga dihitung pemicu.
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM uji_ctx WHERE k='admin'))::text, true);
SET LOCAL ROLE authenticated;

INSERT INTO laundry_orders (student_id, partner_id, category, weight_kg, total_price, status)
SELECT (SELECT v::uuid FROM uji_ctx WHERE k='siswa'), (SELECT id FROM laundry_partners WHERE name='Mitra Uji'),
  'kiloan', 2.5, 1, 'DIBAYAR';
INSERT INTO laundry_orders (student_id, partner_id, category, item_count)
SELECT (SELECT v::uuid FROM uji_ctx WHERE k='siswa'), (SELECT id FROM laundry_partners WHERE name='Mitra Uji'),
  'selimut', 1;

DO $$
DECLARE o record;
BEGIN
  SELECT * INTO o FROM laundry_orders WHERE category = 'kiloan' AND student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa');
  ASSERT o.total_price = 17500, 'kiloan 2,5 kg x 7000 = 17500, dapat ' || o.total_price;
  ASSERT o.yayasan_share = 5000 AND o.vendor_share = 12500, 'bagi hasil kiloan';
  ASSERT o.status = 'MENUNGGU_APPROVAL_MITRA', 'status awal dipaksa menunggu mitra';
  SELECT * INTO o FROM laundry_orders WHERE category = 'selimut';
  ASSERT o.total_price = 15000 AND o.yayasan_share = 3000 AND o.vendor_share = 12000, 'bagi hasil non kiloan 20/80';
END $$;

-- Mengubah status langsung ditolak.
DO $$
BEGIN
  BEGIN
    UPDATE laundry_orders SET notes = 'x', status = 'DIBAYAR' WHERE category = 'selimut';
    RAISE EXCEPTION 'harusnya ditolak';
  EXCEPTION WHEN insufficient_privilege THEN NULL;  -- kolom status tidak diberi hak UPDATE
  END;
END $$;

-- 2. Bayar sebelum disetujui mitra ditolak.
DO $$
BEGIN
  BEGIN
    PERFORM laundry_cashier_pay(ARRAY(SELECT id FROM laundry_orders WHERE partner_id = (SELECT id FROM laundry_partners WHERE name='Mitra Uji')), 'tunai', 50000);
    RAISE EXCEPTION 'harusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'harusnya ditolak' THEN RAISE; END IF;
  END;
END $$;

SELECT laundry_review_orders(ARRAY(SELECT id FROM laundry_orders WHERE partner_id = (SELECT id FROM laundry_partners WHERE name='Mitra Uji')), true);

-- 3. Setor Wadiah Rp10.000 lalu bayar dua order (32.500): Wadiah 2.000, bulat ke bawah,
--    uang 50.000, kembalian disimpan sebagai Wadiah.
SELECT laundry_wadiah_deposit((SELECT v::uuid FROM uji_ctx WHERE k='siswa'), 10000, 'tunai', 'uji');

DO $$
DECLARE r jsonb; p record; j record; b integer; v_saldo_awal integer;
BEGIN
  SELECT balance INTO v_saldo_awal FROM laundry_wadiah_balances WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa');
  ASSERT v_saldo_awal = 10000, 'saldo setelah setor';
  r := laundry_cashier_pay(ARRAY(SELECT id FROM laundry_orders WHERE partner_id = (SELECT id FROM laundry_partners WHERE name='Mitra Uji')),
        'tunai', 50000, 2000, true, true);
  SELECT * INTO p FROM laundry_payments WHERE id = (r->>'id')::uuid;
  -- total 32.500, Wadiah 2.000 -> 30.500, dibulatkan 30.500 (kelipatan 500, tanpa potongan)
  ASSERT p.total_bill = 32500 AND p.wadiah_used = 2000 AND p.rounding_discount = 0 AND p.amount_due = 30500, 'rincian bayar ' || row_to_json(p)::text;
  ASSERT p.change_amount = 19500 AND p.change_to_wadiah = 19500, 'kembalian ke wadiah';
  SELECT balance INTO b FROM laundry_wadiah_balances WHERE student_id = p.student_id;
  ASSERT b = 10000 - 2000 + 19500, 'saldo akhir wadiah ' || b;
  SELECT total_debit, total_kredit, status, nomor INTO j FROM jurnal WHERE id = p.jurnal_id;
  ASSERT j.total_debit = j.total_kredit AND j.total_debit = 52000 AND j.status = 'posted' AND j.nomor LIKE 'JL-%', 'jurnal bayar ' || row_to_json(j)::text;
  ASSERT (SELECT count(*) FROM laundry_orders WHERE payment_id = p.id AND status = 'DIBAYAR') = 2, 'order lunas';
  ASSERT (SELECT sum(wadiah_used) FROM laundry_orders WHERE payment_id = p.id) = 2000, 'wadiah per order';
END $$;

-- 4. Potongan pembulatan: order 7.000 x 1,3 kg = 9.100 -> bayar 9.000, potongan 100.
INSERT INTO laundry_orders (student_id, partner_id, category, weight_kg)
SELECT (SELECT v::uuid FROM uji_ctx WHERE k='siswa2'), (SELECT id FROM laundry_partners WHERE name='Mitra Uji'), 'kiloan', 1.3;
SELECT laundry_review_orders(ARRAY(SELECT id FROM laundry_orders WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa2')), true);
DO $$
DECLARE r jsonb; p record; d record;
BEGIN
  r := laundry_cashier_pay(ARRAY(SELECT id FROM laundry_orders WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa2') AND status='DISETUJUI_MITRA'),
       'tunai', 10000, 0, true, false);
  SELECT * INTO p FROM laundry_payments WHERE id = (r->>'id')::uuid;
  ASSERT p.total_bill = 9100 AND p.rounding_discount = 100 AND p.amount_due = 9000 AND p.change_amount = 1000 AND p.change_to_wadiah = 0, 'pembulatan ' || row_to_json(p)::text;
  SELECT sum(debit) FILTER (WHERE a.kode='1205') kas, sum(debit) FILTER (WHERE a.kode='4209') pot, sum(kredit) FILTER (WHERE a.kode='4209') pend
    INTO d FROM jurnal_detail jd JOIN akun_rekening a ON a.id = jd.akun_id WHERE jd.jurnal_id = p.jurnal_id;
  ASSERT d.kas = 9000 AND d.pot = 100 AND d.pend = 9100, 'jurnal pembulatan ' || row_to_json(d)::text;
END $$;

-- 5. Setoran mitra: dua order siswa 1 + satu order siswa 2.
DO $$
DECLARE r jsonb; j record;
BEGIN
  r := laundry_record_partner_settlement((SELECT id FROM laundry_partners WHERE name='Mitra Uji'),
       (now() AT TIME ZONE 'Asia/Jakarta')::date, (now() AT TIME ZONE 'Asia/Jakarta')::date);
  ASSERT (r->>'order_count')::int = 3, 'jumlah order setoran';
  ASSERT (r->>'amount_paid')::int = 12500 + 12000 + 6500, 'nilai setoran ' || r::text;
  BEGIN
    PERFORM laundry_record_partner_settlement((SELECT id FROM laundry_partners WHERE name='Mitra Uji'),
       (now() AT TIME ZONE 'Asia/Jakarta')::date, (now() AT TIME ZONE 'Asia/Jakarta')::date);
    RAISE EXCEPTION 'harusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'harusnya ditolak' THEN RAISE; END IF;
  END;
END $$;

-- 6. Orang tua: baca hanya anaknya, bayar penuh dengan Wadiah.
RESET ROLE;
INSERT INTO laundry_orders (student_id, partner_id, category, item_count)
SELECT (SELECT v::uuid FROM uji_ctx WHERE k='siswa'), (SELECT id FROM laundry_partners WHERE name='Mitra Uji'), 'handuk', 2;
SELECT set_config('laundry.bypass', 'on', true);
UPDATE laundry_orders SET status = 'DISETUJUI_MITRA' WHERE category = 'handuk' AND student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa');
SELECT set_config('laundry.bypass', 'off', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM uji_ctx WHERE k='ortu'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb; b integer;
BEGIN
  ASSERT (SELECT count(*) FROM laundry_orders WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa2')) = 0, 'ortu tidak melihat anak lain';
  ASSERT (SELECT count(*) FROM laundry_orders WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa')) = 3, 'ortu melihat order anaknya';
  r := laundry_parent_pay_with_wadiah(ARRAY(SELECT id FROM laundry_orders WHERE category='handuk' AND student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa')));
  SELECT balance INTO b FROM laundry_wadiah_balances WHERE student_id = (SELECT v::uuid FROM uji_ctx WHERE k='siswa');
  ASSERT b = 27500 - 10000, 'saldo setelah ortu bayar ' || b;
  BEGIN
    PERFORM laundry_wadiah_deposit((SELECT v::uuid FROM uji_ctx WHERE k='siswa'), 5000, 'tunai');
    RAISE EXCEPTION 'harusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Akses ditolak' THEN RAISE; END IF;
  END;
END $$;

-- 7. Midtrans (server/service_role): buka sesi, lunasi, idempoten.
RESET ROLE;
INSERT INTO laundry_orders (student_id, partner_id, category, item_count)
SELECT (SELECT v::uuid FROM uji_ctx WHERE k='siswa'), (SELECT id FROM laundry_partners WHERE name='Mitra Uji'), 'bedcover', 1;
SELECT set_config('laundry.bypass', 'on', true);
UPDATE laundry_orders SET status = 'DISETUJUI_MITRA' WHERE category = 'bedcover';
SELECT set_config('laundry.bypass', 'off', true);
-- Server terhubung sebagai <database>_admin (pemilik tabel) bila ada; selain itu service_role.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_database() || '_admin') THEN
    EXECUTE format('SET LOCAL ROLE %I', current_database() || '_admin');
  ELSE
    SET LOCAL ROLE service_role;
  END IF;
END $$;
DO $$
DECLARE r jsonb; p record; d record;
BEGIN
  r := laundry_open_midtrans_session((SELECT v::uuid FROM uji_ctx WHERE k='ortu'),
       ARRAY(SELECT id FROM laundry_orders WHERE category='bedcover'), 'HAT-LDR-UJI-1');
  ASSERT (r->>'amount')::int = 15000, 'nominal sesi';
  r := laundry_settle_midtrans('HAT-LDR-UJI-1', 15000, 'qris', now());
  ASSERT NOT (r->>'already_paid')::boolean, 'lunas pertama';
  r := laundry_settle_midtrans('HAT-LDR-UJI-1', 15000, 'qris', now());
  ASSERT (r->>'already_paid')::boolean, 'idempoten';
  SELECT * INTO p FROM laundry_payments WHERE midtrans_order_id = 'HAT-LDR-UJI-1';
  SELECT sum(debit) FILTER (WHERE a.kode='1210') bank, sum(kredit) FILTER (WHERE a.kode='4209') pend
    INTO d FROM jurnal_detail jd JOIN akun_rekening a ON a.id = jd.akun_id WHERE jd.jurnal_id = p.jurnal_id;
  ASSERT d.bank = 15000 AND d.pend = 15000, 'jurnal midtrans';
END $$;
RESET ROLE;

-- 8. Jurnal mati sebelum tanggal mulai: tidak ada jurnal.
UPDATE laundry_settings SET journal_start_date = NULL;
DO $$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM uji_ctx WHERE k='admin'))::text, true);
  r := laundry_wadiah_deposit((SELECT v::uuid FROM uji_ctx WHERE k='siswa2'), 5000, 'transfer');
  ASSERT r->>'jurnal_id' IS NULL, 'tanpa jurnal bila tanggal mulai kosong';
END $$;

SELECT 'UJI LAUNDRY LULUS' AS hasil;
