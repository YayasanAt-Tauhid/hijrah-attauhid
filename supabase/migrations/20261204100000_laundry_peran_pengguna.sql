-- Modul Laundry: izinkan peran laundry_petugas, laundry_kasir, laundry_mitra di users_profile.
-- Definisi lain sama persis dengan versi produksi (dicek 4 Des 2026 di clone = salinan produksi).
-- Rollback: CREATE OR REPLACE dengan daftar peran tanpa tiga peran laundry (pastikan tidak ada
-- pengguna berperan laundry_* lebih dulu).
CREATE OR REPLACE FUNCTION public.validate_user_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.role IS NOT NULL AND NEW.role NOT IN (
    'admin','admin_tu','kepala_sekolah','guru','keuangan','kasir','pustakawan','siswa','ortu',
    'sekretaris_yayasan','bendahara',
    'laundry_petugas','laundry_kasir','laundry_mitra'
  ) THEN
    RAISE EXCEPTION 'role tidak valid: %', NEW.role;
  END IF;
  IF NEW.role = 'admin_tu' THEN
    IF NEW.departemen_id IS NULL THEN
      RAISE EXCEPTION 'Admin TU wajib memiliki lembaga';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.departemen d
      WHERE d.id = NEW.departemen_id
        AND d.aktif = true
        AND d.kategori = 'unit_pendidikan'
    ) THEN
      RAISE EXCEPTION 'Lembaga Admin TU tidak valid atau bukan unit pendidikan';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
