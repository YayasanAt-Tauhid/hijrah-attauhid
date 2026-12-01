-- 20261201030000_spmb_gratis_pendaftaran_anak_ptk.sql
-- SUDAH DITERAPKAN di produksi (proj_kqylkreswang) 1 Des 2026 ~09.56 WIB. Simpan di repo untuk riwayat.
-- spmb_finance_status: pendaftaran yang digratiskan 100% lewat skema "Potongan Anak PTK"
-- (tagihan lunas, netto 0, siswa_diskon disetujui) dianggap lunas, sama seperti promo gelombang 1.
-- Data satu kali (Syifaussakinah) TIDAK termasuk di file ini; diterapkan terpisah via psql pada 1 Des 2026.
CREATE OR REPLACE FUNCTION public.spmb_finance_status(p_siswa_id uuid, p_jenis_id uuid, p_registered_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  allowed boolean := false;
  paid numeric := 0;
  paid_date date;
  promo_free boolean := false;
BEGIN
  IF p_siswa_id IS NULL THEN
    RAISE EXCEPTION 'Siswa wajib diisi';
  END IF;

  IF auth.role() = 'service_role' THEN
    allowed := true;
  ELSIF uid IS NOT NULL THEN
    allowed :=
      public.has_role(uid, 'admin')
      OR (
        public.has_role(uid, 'kepala_sekolah')
        AND public.can_access_spmb_siswa(uid, p_siswa_id)
      )
      OR (
        public.has_role(uid, 'admin_tu')
        AND public.can_access_spmb_siswa(uid, p_siswa_id)
      )
      OR public.is_own_siswa(uid, p_siswa_id)
      OR public.is_ortu_of(uid, p_siswa_id);
  END IF;

  IF NOT allowed THEN
    RAISE EXCEPTION 'Akses status pembayaran SPMB ditolak';
  END IF;

  IF p_jenis_id IS NOT NULL THEN
    SELECT COALESCE(sum(p.jumlah), 0), max(p.tanggal_bayar)
    INTO paid, paid_date
    FROM public.pembayaran p
    WHERE p.siswa_id = p_siswa_id
      AND p.jenis_id = p_jenis_id
      AND p.jurnal_id IS NOT NULL
      AND p.tanggal_bayar >= p_registered_at::date;

    SELECT EXISTS (
      SELECT 1
      FROM public.tagihan t
      JOIN public.siswa_diskon sd ON sd.id = t.siswa_diskon_id
      JOIN public.skema_diskon sk ON sk.id = sd.skema_diskon_id
      WHERE t.siswa_id = p_siswa_id
        AND t.jenis_id = p_jenis_id
        AND t.status = 'lunas'
        AND t.nominal = 0
        AND t.nominal_diskon > 0
        AND sd.status = 'disetujui'
        AND (
          sk.kategori = 'promo'
          -- Anak PTK: biaya pendaftaran SPMB digratiskan 100% (keputusan yayasan 1 Des 2026).
          OR sk.id = '1edb54d1-ce31-4afd-82bc-21b514ed6c33'::uuid -- skema "Potongan Anak PTK"
        )
    )
    INTO promo_free;
  END IF;

  RETURN jsonb_build_object(
    'dibayar', COALESCE(paid, 0),
    'tanggal_pembayaran', paid_date,
    'gratis_pendaftaran', promo_free
  );
END
$function$;
