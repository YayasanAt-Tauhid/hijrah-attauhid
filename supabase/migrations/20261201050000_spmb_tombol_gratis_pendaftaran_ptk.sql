-- 20261201050000_spmb_tombol_gratis_pendaftaran_ptk.sql
-- Admin/keuangan dapat menggratiskan biaya pendaftaran SPMB (100%) untuk anak PTK
-- dari halaman Pembayaran SPMB. Pola pembukuan sama dengan promo gelombang 1:
-- siswa_diskon "Potongan Anak PTK" disetujui -> generate_tagihan_batch (Dr 4602 / Cr 4104)
-- -> tagihan netto Rp0 ditandai lunas. spmb_finance_status (20261201030000) sudah
-- mengenali skema ini sebagai gratis pendaftaran.

-- Pencarian pegawai aktif (hanya id + nama) untuk memilih orang tua PTK.
CREATE OR REPLACE FUNCTION public.spmb_cari_pegawai_ptk(p_search text)
RETURNS TABLE(id uuid, nama text)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'keuangan')) THEN
    RAISE EXCEPTION 'Anda tidak memiliki akses untuk mencari pegawai PTK';
  END IF;
  IF length(btrim(COALESCE(p_search,''))) < 2 THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT p.id, p.nama
    FROM public.pegawai p
    WHERE p.status = 'aktif'
      AND p.nama ILIKE '%' || btrim(p_search) || '%'
    ORDER BY p.nama
    LIMIT 20;
END;
$function$;

CREATE OR REPLACE FUNCTION public.spmb_gratiskan_pendaftaran_ptk(
  p_siswa_id uuid,
  p_pegawai_id uuid,
  p_dokumen_url text,
  p_catatan text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_skema_ptk constant uuid := '1edb54d1-ce31-4afd-82bc-21b514ed6c33'; -- Potongan Anak PTK
  v_uid uuid := auth.uid();
  s public.siswa;
  d public.siswa_detail;
  v_pegawai public.pegawai;
  v_target_dept uuid;
  v_target_cohort uuid;
  v_registered_at timestamptz;
  v_jenis_id uuid;
  v_jenis_nama text;
  v_nominal_default numeric;
  v_bruto numeric;
  v_book public.tahun_buku;
  v_diskon_id uuid;
  v_errors text[];
  v_tagihan public.tagihan;
  v_nomor_jurnal text;
BEGIN
  IF v_uid IS NULL OR NOT (public.has_role(v_uid,'admin') OR public.has_role(v_uid,'keuangan')) THEN
    RAISE EXCEPTION 'Anda tidak memiliki akses untuk menggratiskan biaya pendaftaran SPMB';
  END IF;
  IF p_dokumen_url IS NULL OR btrim(p_dokumen_url) !~* '^https?://' THEN
    RAISE EXCEPTION 'Tautan bukti PTK wajib diisi (diawali http:// atau https://)';
  END IF;

  SELECT * INTO v_pegawai FROM public.pegawai WHERE id = p_pegawai_id;
  IF NOT FOUND OR v_pegawai.status IS DISTINCT FROM 'aktif' THEN
    RAISE EXCEPTION 'Pegawai orang tua PTK tidak ditemukan atau tidak aktif';
  END IF;

  SELECT * INTO s FROM public.siswa WHERE id = p_siswa_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Calon murid tidak ditemukan'; END IF;
  SELECT * INTO d FROM public.siswa_detail WHERE siswa_id = s.id AND spmb_gelombang_id IS NOT NULL
    ORDER BY spmb_registered_at DESC NULLS LAST LIMIT 1;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Siswa ini tidak terdaftar sebagai pendaftar SPMB'; END IF;

  v_target_dept := COALESCE(d.spmb_departemen_tujuan_id, s.departemen_id);
  v_target_cohort := COALESCE(d.spmb_angkatan_tujuan_id, s.angkatan_id);
  v_registered_at := COALESCE(d.spmb_registered_at, s.created_at, clock_timestamp());

  SELECT kp.jenis_pembayaran_id, jp.nama, jp.nominal
  INTO v_jenis_id, v_jenis_nama, v_nominal_default
  FROM public.konfigurasi_pmb kp
  JOIN public.jenis_pembayaran jp ON jp.id = kp.jenis_pembayaran_id
  WHERE kp.departemen_id = v_target_dept AND jp.aktif = true
  LIMIT 1;
  IF v_jenis_id IS NULL THEN
    RAISE EXCEPTION 'Konfigurasi biaya pendaftaran SPMB belum tersedia untuk lembaga tujuan';
  END IF;

  IF EXISTS (SELECT 1 FROM public.pembayaran p WHERE p.siswa_id = s.id AND p.jenis_id = v_jenis_id) THEN
    RAISE EXCEPTION 'Calon murid sudah memiliki pembayaran pendaftaran; batalkan pembayarannya dulu bila perlu';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tagihan t WHERE t.siswa_id = s.id AND t.jenis_id = v_jenis_id
             AND t.status NOT IN ('dibatalkan','dihapusbuku')) THEN
    RAISE EXCEPTION 'Calon murid sudah memiliki tagihan pendaftaran (gratis/promo atau lainnya)';
  END IF;

  SELECT * INTO v_book FROM public.tahun_buku tb
  WHERE v_registered_at::date BETWEEN tb.tanggal_mulai AND tb.tanggal_selesai
  ORDER BY tb.tanggal_mulai DESC, tb.id LIMIT 1;
  IF v_book.id IS NULL THEN
    RAISE EXCEPTION 'Tahun buku untuk tanggal pendaftaran SPMB belum dikonfigurasi';
  END IF;
  IF COALESCE(v_book.ditutup,false) THEN
    RAISE EXCEPTION 'Tahun buku % sudah ditutup; hubungi bendahara untuk koreksi manual', v_book.nama;
  END IF;

  v_bruto := COALESCE(public.get_tarif_siswa(v_jenis_id, s.id, NULL, v_book.id, v_target_cohort), v_nominal_default, 0);
  IF v_bruto <= 0 THEN
    RAISE EXCEPTION 'Tarif biaya pendaftaran SPMB belum dikonfigurasi';
  END IF;

  INSERT INTO public.siswa_diskon (
    siswa_id, skema_diskon_id, jenis_id, periode_mulai, periode_selesai, nilai, status,
    catatan, dokumen_url, diajukan_oleh, diajukan_at, diputuskan_oleh, diputuskan_at
  ) VALUES (
    s.id, c_skema_ptk, v_jenis_id, v_book.tanggal_mulai, v_book.tanggal_selesai, 100, 'disetujui',
    'Gratis biaya pendaftaran SPMB anak PTK. Orang tua PTK: ' || v_pegawai.nama
      || COALESCE('. ' || NULLIF(btrim(p_catatan),''), ''),
    btrim(p_dokumen_url), v_uid, clock_timestamp(), v_uid, clock_timestamp()
  ) RETURNING id INTO v_diskon_id;

  SELECT g.errors INTO v_errors
  FROM public.generate_tagihan_batch(
    v_jenis_id, v_book.id, NULL, v_target_dept,
    jsonb_build_array(jsonb_build_object('siswa_id', s.id, 'kelas_id', NULL)), v_uid
  ) g;
  IF COALESCE(array_length(v_errors,1),0) > 0 THEN
    RAISE EXCEPTION 'Gagal membukukan gratis pendaftaran: %', array_to_string(v_errors,'; ');
  END IF;

  SELECT * INTO v_tagihan FROM public.tagihan t
  WHERE t.siswa_id = s.id AND t.jenis_id = v_jenis_id AND t.tahun_ajaran_id = v_book.id AND t.bulan IS NULL
  LIMIT 1;
  IF v_tagihan.id IS NULL OR COALESCE(v_tagihan.nominal,0) <> 0
     OR v_tagihan.siswa_diskon_id IS DISTINCT FROM v_diskon_id THEN
    RAISE EXCEPTION 'Tagihan gratis pendaftaran tidak terbentuk dengan benar';
  END IF;

  UPDATE public.tagihan SET status = 'lunas'
  WHERE id = v_tagihan.id AND status IN ('terjadwal','belum_bayar') AND pembayaran_id IS NULL;
  UPDATE public.siswa_diskon SET diterapkan_at = clock_timestamp() WHERE id = v_diskon_id;

  SELECT j.nomor INTO v_nomor_jurnal FROM public.jurnal j WHERE j.id = v_tagihan.jurnal_piutang_id;

  RETURN jsonb_build_object(
    'tagihan_id', v_tagihan.id,
    'siswa_diskon_id', v_diskon_id,
    'jenis_nama', v_jenis_nama,
    'nominal_bruto', COALESCE(v_tagihan.nominal_bruto, v_bruto),
    'nomor_jurnal', v_nomor_jurnal,
    'pegawai_nama', v_pegawai.nama
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.spmb_cari_pegawai_ptk(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spmb_cari_pegawai_ptk(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.spmb_gratiskan_pendaftaran_ptk(uuid,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spmb_gratiskan_pendaftaran_ptk(uuid,uuid,text,text) TO authenticated, service_role;

-- Samakan pemilik dengan fungsi keuangan lain (bukan superuser).
ALTER FUNCTION public.spmb_cari_pegawai_ptk(text) OWNER TO proj_kqylkreswang_admin;
ALTER FUNCTION public.spmb_gratiskan_pendaftaran_ptk(uuid,uuid,text,text) OWNER TO proj_kqylkreswang_admin;
