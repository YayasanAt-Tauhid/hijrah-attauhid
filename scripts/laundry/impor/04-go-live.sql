-- Go-live modul Laundry: aktifkan jurnal otomatis dan pindahkan saldo Wadiah dari pendapatan ke titipan.
-- Jalankan sekali, setelah 02-impor.sql (COMMIT), dengan -v tanggal=YYYY-MM-DD (tanggal pindah).
-- Selama ini setoran Wadiah dijurnal bendahara sebagai pendapatan 4209; saldo yang belum terpakai
-- adalah titipan orang tua, jadi dipindah: Debit 4209 Pendapatan Laundry, Kredit 2113 Titipan Wadiah.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.jurnal WHERE referensi = 'laundry-wadiah-awal') THEN
    RAISE EXCEPTION 'Jurnal penyesuaian saldo Wadiah sudah pernah dibuat';
  END IF;
END $$;
UPDATE public.laundry_settings SET journal_start_date = :'tanggal'::date, updated_at = now() WHERE id = 1;

SELECT public.laundry_post_journal(:'tanggal'::date,
  'PENYESUAIAN SALDO WADIAH LAUNDRY (PINDAH DARI APLIKASI LAMA KE HIJRAH)',
  'laundry-wadiah-awal',
  jsonb_build_array(
    jsonb_build_object('setting','laundry_pendapatan','debit',x.total,'kredit',0,
      'keterangan','Saldo Wadiah ' || x.n || ' siswa per pindah aplikasi'),
    jsonb_build_object('setting','laundry_titipan_wadiah','debit',0,'kredit',x.total,
      'keterangan','Saldo Wadiah ' || x.n || ' siswa per pindah aplikasi')))
  AS jurnal_id
FROM (SELECT sum(balance) AS total, count(*) FILTER (WHERE balance > 0) AS n FROM laundry_lama.student_wadiah_balance) x;

SELECT j.nomor, j.tanggal, a.kode, a.nama, d.debit, d.kredit
FROM public.jurnal j JOIN public.jurnal_detail d ON d.jurnal_id = j.id JOIN public.akun_rekening a ON a.id = d.akun_id
WHERE j.referensi = 'laundry-wadiah-awal' ORDER BY d.urutan;
COMMIT;
