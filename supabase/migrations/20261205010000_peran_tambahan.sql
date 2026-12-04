-- Peran tambahan per akun: satu orang bisa memegang peran utama (mis. kasir sekolah)
-- sekaligus peran unit usaha (mis. Kasir Laundry) tanpa akun/email kedua.
-- Hanya peran unit usaha yang boleh menjadi peran tambahan, jadi peran inti
-- (admin, keuangan, dst.) tidak bisa diberikan lewat kolom ini.

ALTER TABLE public.users_profile
  ADD COLUMN IF NOT EXISTS peran_tambahan text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.users_profile.peran_tambahan IS
  'Peran unit usaha tambahan di samping role (laundry_kasir, laundry_petugas, laundry_mitra).';

CREATE OR REPLACE FUNCTION public.validate_user_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_bad text;
BEGIN
  IF NEW.role IS NOT NULL AND NEW.role NOT IN (
    'admin','admin_tu','kepala_sekolah','guru','keuangan','kasir','pustakawan','siswa','ortu',
    'sekretaris_yayasan','bendahara',
    'laundry_petugas','laundry_kasir','laundry_mitra'
  ) THEN
    RAISE EXCEPTION 'role tidak valid: %', NEW.role;
  END IF;

  -- Peran tambahan: hanya peran unit usaha, tanpa duplikat dan tanpa mengulang peran utama.
  NEW.peran_tambahan := COALESCE(NEW.peran_tambahan, '{}');
  SELECT r INTO v_bad FROM unnest(NEW.peran_tambahan) r
  WHERE r IS NULL OR r NOT IN ('laundry_petugas','laundry_kasir','laundry_mitra') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'peran tambahan tidak valid: %', COALESCE(v_bad, 'NULL');
  END IF;
  NEW.peran_tambahan := ARRAY(
    SELECT DISTINCT r FROM unnest(NEW.peran_tambahan) r
    WHERE r IS DISTINCT FROM NEW.role ORDER BY r);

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

-- has_role ikut membaca peran tambahan (hanya peran unit usaha, lihat di atas).
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.users_profile u
    WHERE u.id = _user_id
      AND (
        u.role = _role
        OR _role = ANY(u.peran_tambahan)
        OR (
          _role = 'keuangan'
          AND u.role IN ('bendahara','sekretaris_yayasan')
          AND COALESCE(u.aktif, true)
          AND EXISTS (
            SELECT 1 FROM public.role_permissions rp
            WHERE rp.role = u.role AND rp.permission = 'keuangan.akses_data'
          )
        )
      )
  )
$function$;

-- Peran yang berlaku di modul Laundry: peran utama bila pengelola/peran laundry,
-- selain itu peran tambahan laundry dengan prioritas kasir > petugas > mitra.
-- Sama dengan effectiveLaundryRole() di src/lib/laundry.ts.
CREATE OR REPLACE FUNCTION public.laundry_current_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN u.role IN ('admin','bendahara','keuangan','laundry_petugas','laundry_kasir','laundry_mitra') THEN u.role
    WHEN 'laundry_kasir' = ANY(u.peran_tambahan) THEN 'laundry_kasir'
    WHEN 'laundry_petugas' = ANY(u.peran_tambahan) THEN 'laundry_petugas'
    WHEN 'laundry_mitra' = ANY(u.peran_tambahan) THEN 'laundry_mitra'
    ELSE u.role
  END
  FROM public.users_profile u
  WHERE u.id = auth.uid() AND COALESCE(u.aktif, true)
$$;
