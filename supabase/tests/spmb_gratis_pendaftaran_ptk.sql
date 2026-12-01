-- Uji fungsi spmb_gratiskan_pendaftaran_ptk (tombol "Gratiskan (Anak PTK)" di Pembayaran SPMB).
-- Jalankan di SALINAN database, dibungkus BEGIN ... ROLLBACK, misalnya:
--   { echo 'BEGIN;'; cat spmb_gratis_pendaftaran_ptk.sql; echo 'ROLLBACK;'; } | psql -d proj_test_xxx
DO $$
DECLARE
  v_keu uuid; v_guru uuid; v_pegawai uuid;
  v_sid uuid; v_jenis uuid; v_res jsonb; v_t public.tagihan; v_ready jsonb;
  v_debit_4602 numeric; v_kredit_4104 numeric; v_ok boolean;
BEGIN
  SELECT id INTO v_keu FROM public.users_profile WHERE role IN ('keuangan','admin') AND COALESCE(aktif,true) LIMIT 1;
  v_guru := gen_random_uuid(); -- pengguna tanpa peran keuangan/admin
  SELECT id INTO v_pegawai FROM public.pegawai WHERE status='aktif' LIMIT 1;

  -- Calon gelombang 2 (tanpa promo) yang belum bayar & belum punya tagihan pendaftaran.
  SELECT sd.siswa_id, kp.jenis_pembayaran_id INTO v_sid, v_jenis
  FROM public.siswa_detail sd
  JOIN public.siswa s ON s.id = sd.siswa_id
  JOIN public.spmb_gelombang g ON g.id = sd.spmb_gelombang_id AND NOT g.gratis_pendaftaran
  JOIN public.konfigurasi_pmb kp ON kp.departemen_id = COALESCE(sd.spmb_departemen_tujuan_id, s.departemen_id)
  WHERE NOT EXISTS (SELECT 1 FROM public.pembayaran p WHERE p.siswa_id = sd.siswa_id AND p.jenis_id = kp.jenis_pembayaran_id)
    AND NOT EXISTS (SELECT 1 FROM public.tagihan t WHERE t.siswa_id = sd.siswa_id AND t.jenis_id = kp.jenis_pembayaran_id)
  LIMIT 1;
  IF v_keu IS NULL OR v_guru IS NULL OR v_pegawai IS NULL OR v_sid IS NULL THEN
    RAISE EXCEPTION 'Fixture tidak lengkap (keu %, guru %, pegawai %, siswa %)', v_keu, v_guru, v_pegawai, v_sid;
  END IF;

  -- 1) Peran tanpa akses keuangan ditolak.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_guru, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.spmb_gratiskan_pendaftaran_ptk(v_sid, v_pegawai, 'https://contoh.test/bukti', 'uji');
    RAISE EXCEPTION 'GAGAL: guru seharusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'GAGAL:%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_keu, 'role', 'authenticated')::text, true);

  -- 2) Bukti wajib diisi.
  BEGIN
    PERFORM public.spmb_gratiskan_pendaftaran_ptk(v_sid, v_pegawai, '  ', 'uji');
    RAISE EXCEPTION 'GAGAL: tanpa bukti seharusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'GAGAL:%' THEN RAISE; END IF;
  END;

  -- 3) Pegawai tidak dikenal ditolak.
  BEGIN
    PERFORM public.spmb_gratiskan_pendaftaran_ptk(v_sid, gen_random_uuid(), 'https://contoh.test/bukti', 'uji');
    RAISE EXCEPTION 'GAGAL: pegawai tak dikenal seharusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'GAGAL:%' THEN RAISE; END IF;
  END;

  -- 4) Jalur sukses: tagihan Rp0 lunas, jurnal Dr 4602 / Cr 4104, readiness lunas.
  v_res := public.spmb_gratiskan_pendaftaran_ptk(v_sid, v_pegawai, 'https://contoh.test/bukti', 'uji');
  SELECT * INTO v_t FROM public.tagihan WHERE id = (v_res->>'tagihan_id')::uuid;
  IF v_t.status <> 'lunas' OR v_t.nominal <> 0 OR v_t.nominal_diskon <> v_t.nominal_bruto OR v_t.nominal_bruto <= 0 THEN
    RAISE EXCEPTION 'GAGAL: tagihan tidak sesuai %', row_to_json(v_t);
  END IF;
  SELECT COALESCE(sum(d.debit) FILTER (WHERE a.kode='4602'),0), COALESCE(sum(d.kredit) FILTER (WHERE a.kode='4104'),0)
    INTO v_debit_4602, v_kredit_4104
  FROM public.jurnal_detail d JOIN public.akun_rekening a ON a.id = d.akun_id
  WHERE d.jurnal_id = v_t.jurnal_piutang_id;
  IF v_debit_4602 <> v_t.nominal_bruto OR v_kredit_4104 <> v_t.nominal_bruto THEN
    RAISE EXCEPTION 'GAGAL: jurnal 4602/4104 tidak sesuai (% / %)', v_debit_4602, v_kredit_4104;
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.siswa_diskon sd WHERE sd.id = v_t.siswa_diskon_id
    AND sd.status='disetujui' AND sd.diterapkan_at IS NOT NULL AND sd.dokumen_url='https://contoh.test/bukti'
    AND sd.diajukan_oleh = v_keu AND sd.skema_diskon_id='1edb54d1-ce31-4afd-82bc-21b514ed6c33') INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'GAGAL: siswa_diskon PTK tidak tercatat lengkap'; END IF;
  v_ready := public.spmb_readiness(v_sid);
  IF (v_ready->>'lunas')::boolean IS NOT TRUE OR (v_ready->'kekurangan') ? 'pelunasan pembayaran SPMB' THEN
    RAISE EXCEPTION 'GAGAL: readiness belum lunas %', v_ready;
  END IF;

  -- 5) Tidak boleh dua kali.
  BEGIN
    PERFORM public.spmb_gratiskan_pendaftaran_ptk(v_sid, v_pegawai, 'https://contoh.test/bukti', 'uji');
    RAISE EXCEPTION 'GAGAL: pemanggilan kedua seharusnya ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'GAGAL:%' THEN RAISE; END IF;
  END;

  -- 6) Pencarian pegawai hanya untuk admin/keuangan dan hanya mengembalikan id+nama.
  IF NOT EXISTS (SELECT 1 FROM public.spmb_cari_pegawai_ptk(left((SELECT nama FROM public.pegawai WHERE id=v_pegawai),3))) THEN
    RAISE EXCEPTION 'GAGAL: pencarian pegawai kosong';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_guru, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.spmb_cari_pegawai_ptk('a');
    RAISE EXCEPTION 'GAGAL: guru seharusnya tidak bisa mencari pegawai lewat fungsi ini';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'GAGAL:%' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'LULUS: spmb_gratis_pendaftaran_ptk (siswa uji %)', v_sid;
END $$;
