-- Rekonsiliasi impor Laundry lama: bandingkan laundry_lama.* dengan laundry_* Hijrah.
-- Dipanggil dari 02-impor.sql (dalam transaksi); bisa juga dijalankan sendiri setelahnya.
-- Selisih pada pemeriksaan wajib membatalkan transaksi impor.
CREATE TEMP TABLE IF NOT EXISTS _rekon (urut int, pemeriksaan text, lama numeric, hijrah numeric, wajib boolean);
TRUNCATE _rekon;
INSERT INTO _rekon VALUES
 (1, 'Siswa lama', (SELECT count(*) FROM laundry_lama.students), (SELECT count(*) FROM public.laundry_student_map), true),
 (2, 'Siswa terpetakan ke Hijrah (NIK)', NULL, (SELECT count(*) FROM public.laundry_student_map WHERE siswa_id IS NOT NULL), false),
 (3, 'Mitra', (SELECT count(*) FROM laundry_lama.laundry_partners), (SELECT count(*) FROM public.laundry_partners WHERE legacy_id IS NOT NULL), true),
 (4, 'Order', (SELECT count(*) FROM laundry_lama.laundry_orders), (SELECT count(*) FROM public.laundry_orders WHERE legacy_id IS NOT NULL), true),
 (5, 'Nilai semua order (Rp)', (SELECT sum(total_price) FROM laundry_lama.laundry_orders), (SELECT sum(total_price) FROM public.laundry_orders WHERE legacy_id IS NOT NULL), true),
 (6, 'Order lunas', (SELECT count(*) FROM laundry_lama.laundry_orders WHERE status IN ('DIBAYAR','SELESAI')),
     (SELECT count(*) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status IN ('DIBAYAR','SELESAI')), true),
 (7, 'Nilai order lunas (Rp)', (SELECT sum(total_price) FROM laundry_lama.laundry_orders WHERE status IN ('DIBAYAR','SELESAI')),
     (SELECT sum(total_price) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status IN ('DIBAYAR','SELESAI')), true),
 (8, 'Tagihan belum dibayar (order)', (SELECT count(*) FROM laundry_lama.laundry_orders WHERE status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN')),
     (SELECT count(*) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status = 'DISETUJUI_MITRA'), true),
 (9, 'Tagihan belum dibayar (Rp, setelah Wadiah)',
     (SELECT sum(total_price - COALESCE(wadiah_used,0)) FROM laundry_lama.laundry_orders WHERE status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN')),
     (SELECT sum(total_price - wadiah_used) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status = 'DISETUJUI_MITRA'), true),
 (10, 'Tagihan belum dibayar milik siswa belum terpetakan (Rp)', NULL,
     (SELECT COALESCE(sum(total_price - wadiah_used),0) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status = 'DISETUJUI_MITRA' AND student_id IS NULL), false),
 (11, 'Bagian mitra semua order lunas (Rp)', (SELECT sum(vendor_share) FROM laundry_lama.laundry_orders WHERE status IN ('DIBAYAR','SELESAI')),
     (SELECT sum(vendor_share) FROM public.laundry_orders WHERE legacy_id IS NOT NULL AND status IN ('DIBAYAR','SELESAI')), true),
 (12, 'Transaksi Wadiah', (SELECT count(*) FROM laundry_lama.wadiah_transactions), (SELECT count(*) FROM public.laundry_wadiah_transactions WHERE legacy_id IS NOT NULL), true),
 (13, 'Total saldo Wadiah (Rp)', (SELECT sum(balance) FROM laundry_lama.student_wadiah_balance),
     (SELECT COALESCE(sum(balance),0) FROM public.laundry_wadiah_balances)
     + (SELECT COALESCE(sum(b.balance),0) FROM laundry_lama.student_wadiah_balance b
        JOIN public.laundry_student_map m ON m.legacy_student_id = b.student_id WHERE m.siswa_id IS NULL), true),
 (14, 'Saldo Wadiah tertahan (siswa belum terpetakan, Rp)', NULL,
     (SELECT COALESCE(sum(b.balance),0) FROM laundry_lama.student_wadiah_balance b
      JOIN public.laundry_student_map m ON m.legacy_student_id = b.student_id WHERE m.siswa_id IS NULL), false),
 (15, 'Siswa terpetakan yang saldonya beda', 0,
     (SELECT count(*) FROM (
        SELECT m.siswa_id, sum(b.balance) AS lama FROM laundry_lama.student_wadiah_balance b
        JOIN public.laundry_student_map m ON m.legacy_student_id = b.student_id WHERE m.siswa_id IS NOT NULL GROUP BY 1) x
      LEFT JOIN public.laundry_wadiah_balances w ON w.student_id = x.siswa_id
      WHERE COALESCE(w.balance, 0) <> x.lama), true),
 (16, 'Saldo terakhir transaksi = saldo tersimpan (siswa lama)', (SELECT count(*) FROM laundry_lama.student_wadiah_balance),
     (SELECT count(*) FROM laundry_lama.student_wadiah_balance b WHERE b.balance = (
        SELECT t.balance_after FROM public.laundry_wadiah_transactions t WHERE t.legacy_student_id = b.student_id
        AND t.transaction_type <> 'sedekah' ORDER BY t.created_at DESC, t.id DESC LIMIT 1)), true),
 (17, 'Order lama yang tercatat sudah disetor ke mitra', NULL,
     (SELECT count(*) FROM public.laundry_partner_settlement_lines l JOIN public.laundry_orders o ON o.id = l.order_id WHERE o.legacy_id IS NOT NULL), false),
 (18, 'Bagian mitra order disetujui yang BELUM disetor (Rp)', NULL,
     (SELECT COALESCE(sum(o.vendor_share),0) FROM public.laundry_orders o WHERE o.status IN ('DIBAYAR','SELESAI','DISETUJUI_MITRA')
      AND NOT EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = o.id)), false);

SELECT urut, pemeriksaan, lama, hijrah,
       CASE WHEN lama IS NULL THEN 'info' WHEN lama = hijrah THEN 'cocok' ELSE 'SELISIH' END AS hasil
FROM _rekon ORDER BY urut;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM _rekon WHERE wajib AND lama IS DISTINCT FROM hijrah) THEN
    RAISE EXCEPTION 'Rekonsiliasi impor Laundry gagal: ada selisih pada pemeriksaan wajib';
  END IF;
END $$;
