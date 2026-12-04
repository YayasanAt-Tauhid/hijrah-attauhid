-- Modul Laundry (gabungan aplikasi Laundry At-Tauhid ke Hijrah).
-- Rancangan: docs/superpowers/specs/2026-12-04-modul-laundry-design.md
--
-- Nama kolom mengikuti aplikasi Laundry lama supaya impor data 1:1. Siswa memakai
-- public.siswa; orang tua dicek lewat public.is_ortu_of. Semua perubahan uang lewat
-- fungsi SECURITY DEFINER yang menulis jurnal di transaksi yang sama.
--
-- Rollback (sebelum ada data): DROP TABLE public.laundry_* CASCADE; DROP FUNCTION
-- public.laundry_* ; DELETE FROM pengaturan_akun WHERE kode_setting LIKE 'laundry_%';
-- DELETE FROM akun_rekening WHERE kode='2113' (bila belum dipakai jurnal).

-- ─── Peran ───────────────────────────────────────────────────────────────────
-- users_profile.role berupa teks bebas; peran baru: laundry_petugas, laundry_kasir,
-- laundry_mitra. Pengelola laundry: admin, bendahara, keuangan.

CREATE OR REPLACE FUNCTION public.laundry_current_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.role FROM public.users_profile u
  WHERE u.id = auth.uid() AND COALESCE(u.aktif, true)
$$;

CREATE OR REPLACE FUNCTION public.laundry_is_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.laundry_current_role() IN ('admin','bendahara','keuangan'), false)
$$;

CREATE OR REPLACE FUNCTION public.laundry_is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.laundry_current_role() IN
    ('admin','bendahara','keuangan','laundry_petugas','laundry_kasir'), false)
$$;

CREATE OR REPLACE FUNCTION public.laundry_is_cashier()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.laundry_current_role() IN
    ('admin','bendahara','keuangan','laundry_kasir'), false)
$$;

-- ─── Tabel ───────────────────────────────────────────────────────────────────

CREATE TABLE public.laundry_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  kiloan_yayasan_per_kg integer NOT NULL DEFAULT 2000 CHECK (kiloan_yayasan_per_kg >= 0),
  kiloan_vendor_per_kg integer NOT NULL DEFAULT 5000 CHECK (kiloan_vendor_per_kg >= 0),
  non_kiloan_yayasan_percent numeric(5,2) NOT NULL DEFAULT 20 CHECK (non_kiloan_yayasan_percent BETWEEN 0 AND 100),
  non_kiloan_vendor_percent numeric(5,2) NOT NULL DEFAULT 80 CHECK (non_kiloan_vendor_percent BETWEEN 0 AND 100),
  rounding_multiple integer NOT NULL DEFAULT 500 CHECK (rounding_multiple > 0),
  wadiah_enabled boolean NOT NULL DEFAULT true,
  parent_online_payment_enabled boolean NOT NULL DEFAULT true,
  departemen_id uuid REFERENCES public.departemen(id) ON DELETE SET NULL,
  -- Jurnal otomatis hanya untuk transaksi pada/setelah tanggal ini; NULL = mati.
  journal_start_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CHECK (non_kiloan_yayasan_percent + non_kiloan_vendor_percent = 100)
);

CREATE TABLE public.laundry_prices (
  category text PRIMARY KEY CHECK (category ~ '^[a-z_]+$'),
  label text NOT NULL,
  price_per_unit integer NOT NULL CHECK (price_per_unit > 0),
  unit_name text NOT NULL CHECK (unit_name IN ('kg','pcs')),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE public.laundry_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  phone text,
  address text,
  is_active boolean NOT NULL DEFAULT true,
  user_id uuid UNIQUE REFERENCES public.users_profile(id) ON DELETE SET NULL,
  legacy_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Peta siswa aplikasi lama ke siswa Hijrah (diisi skrip impor / admin).
CREATE TABLE public.laundry_student_map (
  legacy_student_id uuid PRIMARY KEY,
  siswa_id uuid REFERENCES public.siswa(id) ON DELETE SET NULL,
  legacy_name text NOT NULL,
  legacy_class text,
  legacy_nik text,
  match_method text CHECK (match_method IN ('nik','manual')),
  matched_by uuid,
  matched_at timestamptz,
  CHECK ((siswa_id IS NULL) = (match_method IS NULL))
);
CREATE INDEX laundry_student_map_siswa_idx ON public.laundry_student_map(siswa_id);

-- Satu peristiwa pembayaran (kasir atau QRIS) untuk satu atau beberapa order.
CREATE TABLE public.laundry_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE,
  student_id uuid NOT NULL REFERENCES public.siswa(id),
  channel text NOT NULL CHECK (channel IN ('kasir','portal_wadiah','midtrans')),
  method text NOT NULL CHECK (method IN ('tunai','transfer','wadiah','qris')),
  total_bill integer NOT NULL CHECK (total_bill >= 0),
  wadiah_used integer NOT NULL DEFAULT 0 CHECK (wadiah_used >= 0),
  rounding_discount integer NOT NULL DEFAULT 0 CHECK (rounding_discount >= 0),
  amount_due integer NOT NULL CHECK (amount_due >= 0),
  cash_received integer NOT NULL DEFAULT 0 CHECK (cash_received >= 0),
  change_amount integer NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  change_to_wadiah integer NOT NULL DEFAULT 0 CHECK (change_to_wadiah >= 0),
  midtrans_order_id text UNIQUE,
  payment_type text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  cashier_id uuid,
  jurnal_id uuid REFERENCES public.jurnal(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (total_bill = wadiah_used + rounding_discount + amount_due),
  CHECK (change_to_wadiah <= change_amount)
);
CREATE INDEX laundry_payments_student_idx ON public.laundry_payments(student_id, paid_at DESC);
CREATE INDEX laundry_payments_paid_at_idx ON public.laundry_payments(paid_at);

CREATE TABLE public.laundry_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid REFERENCES public.siswa(id),
  legacy_student_id uuid REFERENCES public.laundry_student_map(legacy_student_id),
  partner_id uuid NOT NULL REFERENCES public.laundry_partners(id),
  staff_id uuid,
  category text NOT NULL REFERENCES public.laundry_prices(category),
  weight_kg numeric(10,2),
  item_count integer,
  price_per_unit integer NOT NULL DEFAULT 0,
  total_price integer NOT NULL DEFAULT 0,
  yayasan_share integer NOT NULL DEFAULT 0,
  vendor_share integer NOT NULL DEFAULT 0,
  laundry_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')::date,
  notes text,
  class_snapshot text,
  status text NOT NULL DEFAULT 'MENUNGGU_APPROVAL_MITRA' CHECK (status IN (
    'DRAFT','MENUNGGU_APPROVAL_MITRA','DITOLAK_MITRA','DISETUJUI_MITRA',
    'MENUNGGU_PEMBAYARAN','DIBATALKAN','DIBAYAR','SELESAI')),
  approved_by uuid,
  approved_at timestamptz,
  rejection_reason text,
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancel_reason text,
  payment_id uuid REFERENCES public.laundry_payments(id),
  paid_at timestamptz,
  paid_by uuid,
  payment_method text,
  -- Kolom pembayaran per order (data lama dan ringkasan baru).
  paid_amount integer,
  change_amount integer,
  rounding_applied integer,
  wadiah_used integer NOT NULL DEFAULT 0 CHECK (wadiah_used >= 0),
  admin_fee integer NOT NULL DEFAULT 0,
  midtrans_order_id text,
  legacy_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (student_id IS NOT NULL OR legacy_student_id IS NOT NULL),
  CHECK (wadiah_used <= total_price)
);
CREATE INDEX laundry_orders_student_idx ON public.laundry_orders(student_id, status);
CREATE INDEX laundry_orders_partner_idx ON public.laundry_orders(partner_id, status);
CREATE INDEX laundry_orders_date_idx ON public.laundry_orders(laundry_date);
CREATE INDEX laundry_orders_payment_idx ON public.laundry_orders(payment_id);
CREATE INDEX laundry_orders_midtrans_idx ON public.laundry_orders(midtrans_order_id) WHERE midtrans_order_id IS NOT NULL;

CREATE TABLE public.laundry_wadiah_balances (
  student_id uuid PRIMARY KEY REFERENCES public.siswa(id),
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_deposited integer NOT NULL DEFAULT 0,
  total_used integer NOT NULL DEFAULT 0,
  total_sedekah integer NOT NULL DEFAULT 0,
  last_transaction_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.laundry_wadiah_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid REFERENCES public.siswa(id),
  legacy_student_id uuid REFERENCES public.laundry_student_map(legacy_student_id),
  transaction_type text NOT NULL CHECK (transaction_type IN
    ('deposit','change_deposit','payment','refund','adjustment','sedekah','reversal')),
  amount integer NOT NULL,
  balance_before integer NOT NULL,
  balance_after integer NOT NULL,
  method text CHECK (method IN ('tunai','transfer')),
  order_id uuid REFERENCES public.laundry_orders(id),
  payment_id uuid REFERENCES public.laundry_payments(id),
  reverses_id uuid UNIQUE REFERENCES public.laundry_wadiah_transactions(id),
  notes text,
  processed_by uuid,
  jurnal_id uuid REFERENCES public.jurnal(id) ON DELETE SET NULL,
  legacy_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (student_id IS NOT NULL OR legacy_student_id IS NOT NULL)
);
CREATE INDEX laundry_wadiah_tx_student_idx ON public.laundry_wadiah_transactions(student_id, created_at DESC);

CREATE TABLE public.laundry_partner_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.laundry_partners(id),
  period_start date,
  period_end date NOT NULL,
  order_count integer NOT NULL CHECK (order_count >= 0),
  vendor_share_total integer NOT NULL CHECK (vendor_share_total >= 0),
  adjustment integer NOT NULL DEFAULT 0,
  amount_paid integer NOT NULL CHECK (amount_paid >= 0),
  paid_on date NOT NULL,
  notes text,
  is_legacy boolean NOT NULL DEFAULT false,
  recorded_by uuid,
  jurnal_id uuid REFERENCES public.jurnal(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (amount_paid = vendor_share_total + adjustment)
);

CREATE TABLE public.laundry_partner_settlement_lines (
  settlement_id uuid NOT NULL REFERENCES public.laundry_partner_settlements(id) ON DELETE CASCADE,
  order_id uuid NOT NULL UNIQUE REFERENCES public.laundry_orders(id),
  vendor_share integer NOT NULL,
  PRIMARY KEY (settlement_id, order_id)
);

CREATE TABLE public.laundry_midtrans_sessions (
  order_id text PRIMARY KEY CHECK (order_id LIKE 'HAT-LDR-%'),
  user_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.siswa(id),
  laundry_order_ids uuid[] NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','failed','cancelled')),
  snap_token text,
  redirect_url text,
  payment_id uuid REFERENCES public.laundry_payments(id),
  last_notification jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX laundry_midtrans_sessions_user_idx ON public.laundry_midtrans_sessions(user_id, created_at DESC);

-- ─── Isian awal ──────────────────────────────────────────────────────────────

INSERT INTO public.laundry_settings (id, departemen_id)
SELECT 1, (SELECT id FROM public.departemen WHERE kode = 'MART ICT' LIMIT 1);

INSERT INTO public.laundry_prices (category, label, price_per_unit, unit_name, sort_order) VALUES
  ('kiloan','Kiloan',7000,'kg',1),
  ('handuk','Handuk',5000,'pcs',2),
  ('selimut','Selimut',15000,'pcs',3),
  ('sprei_kecil','Sprei Kecil',8000,'pcs',4),
  ('sprei_besar','Sprei Besar',15000,'pcs',5),
  ('jaket_tebal','Jaket Tebal',5000,'pcs',6),
  ('bedcover','Bedcover',15000,'pcs',7);

INSERT INTO public.akun_rekening (kode, nama, jenis, saldo_normal, keterangan, pos_isak35, urutan_isak35, kode_isak35)
SELECT '2113', 'TITIPAN WADIAH LAUNDRY', 'liabilitas', 'K',
  'Saldo Wadiah (titipan) orang tua di modul Laundry', 'kewajiban_jangka_pendek', 81, 'titipan'
WHERE NOT EXISTS (SELECT 1 FROM public.akun_rekening WHERE kode = '2113');

INSERT INTO public.pengaturan_akun (kode_setting, akun_id, label, keterangan)
SELECT s.kode_setting, (SELECT id FROM public.akun_rekening WHERE kode = s.kode_akun), s.label, s.ket
FROM (VALUES
  ('laundry_pendapatan','4209','Laundry: Pendapatan','Kredit saat order laundry dibayar'),
  ('laundry_potongan','4209','Laundry: Potongan pembulatan','Debit potongan pembulatan ke bawah (sedekah)'),
  ('laundry_titipan_wadiah','2113','Laundry: Titipan Wadiah','Saldo Wadiah orang tua (utang titipan)'),
  ('laundry_kas','1205','Laundry: Kas/Bank kasir','Uang tunai/transfer yang diterima kasir laundry'),
  ('laundry_beban_mitra','5820','Laundry: Beban bagi hasil mitra','Debit saat bagi hasil dibayar ke mitra')
) AS s(kode_setting, kode_akun, label, ket)
ON CONFLICT (kode_setting) DO NOTHING;

-- ─── Jurnal ──────────────────────────────────────────────────────────────────

-- p_lines: [{"setting":"laundry_kas","debit":1000,"kredit":0,"keterangan":"..."}]
-- Mengembalikan NULL bila jurnal mati / tanggal sebelum journal_start_date.
CREATE OR REPLACE FUNCTION public.laundry_post_journal(
  p_tanggal date, p_keterangan text, p_referensi text, p_lines jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.laundry_settings;
  v_line jsonb;
  v_akun uuid;
  v_debit numeric := 0;
  v_kredit numeric := 0;
  v_id uuid;
  v_nomor text;
  v_urutan integer := 0;
  v_pegawai uuid;
BEGIN
  SELECT * INTO s FROM public.laundry_settings WHERE id = 1;
  IF s.journal_start_date IS NULL OR p_tanggal < s.journal_start_date THEN
    RETURN NULL;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := v_debit + COALESCE((v_line->>'debit')::numeric, 0);
    v_kredit := v_kredit + COALESCE((v_line->>'kredit')::numeric, 0);
  END LOOP;
  IF v_debit <> v_kredit THEN
    RAISE EXCEPTION 'Jurnal laundry tidak seimbang: debit % kredit %', v_debit, v_kredit;
  END IF;
  IF v_debit = 0 THEN
    RETURN NULL;
  END IF;

  SELECT pegawai_id INTO v_pegawai FROM public.users_profile WHERE id = auth.uid();
  PERFORM pg_advisory_xact_lock(hashtext('laundry_nomor_jurnal'));
  v_nomor := public.generate_nomor_jurnal('JL', EXTRACT(YEAR FROM p_tanggal)::int);

  INSERT INTO public.jurnal (nomor, tanggal, keterangan, referensi, total_debit, total_kredit,
                             status, dibuat_oleh, departemen_id, tipe)
  VALUES (v_nomor, p_tanggal, p_keterangan, p_referensi, v_debit, v_kredit,
          'posted', v_pegawai, s.departemen_id, 'normal')
  RETURNING id INTO v_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    IF COALESCE((v_line->>'debit')::numeric, 0) = 0 AND COALESCE((v_line->>'kredit')::numeric, 0) = 0 THEN
      CONTINUE;
    END IF;
    SELECT akun_id INTO v_akun FROM public.pengaturan_akun WHERE kode_setting = v_line->>'setting';
    IF v_akun IS NULL THEN
      RAISE EXCEPTION 'Akun untuk pengaturan % belum diatur', v_line->>'setting';
    END IF;
    v_urutan := v_urutan + 1;
    INSERT INTO public.jurnal_detail (jurnal_id, akun_id, keterangan, debit, kredit, urutan)
    VALUES (v_id, v_akun, COALESCE(v_line->>'keterangan', p_keterangan),
            COALESCE((v_line->>'debit')::numeric, 0), COALESCE((v_line->>'kredit')::numeric, 0), v_urutan);
  END LOOP;
  RETURN v_id;
END $$;

-- ─── Pemicu order ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.laundry_orders_before_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.laundry_settings;
  p public.laundry_prices;
  v_qty numeric;
  v_bypass boolean := COALESCE(current_setting('laundry.bypass', true), '') = 'on';
BEGIN
  IF TG_OP = 'UPDATE' AND NOT v_bypass THEN
    -- Perubahan status pembayaran/persetujuan hanya lewat fungsi.
    IF OLD.status IN ('DIBAYAR','SELESAI','DIBATALKAN') THEN
      RAISE EXCEPTION 'Order yang sudah dibayar/dibatalkan tidak bisa diubah langsung';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.wadiah_used IS DISTINCT FROM OLD.wadiah_used
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.midtrans_order_id IS DISTINCT FROM OLD.midtrans_order_id
       OR NEW.partner_id IS DISTINCT FROM OLD.partner_id AND OLD.status <> 'MENUNGGU_APPROVAL_MITRA'
       OR NEW.student_id IS DISTINCT FROM OLD.student_id THEN
      RAISE EXCEPTION 'Perubahan status atau pembayaran order harus lewat menu Laundry';
    END IF;
    -- Bagian mitra order yang sudah disetor tidak boleh berubah.
    IF (NEW.category IS DISTINCT FROM OLD.category OR NEW.weight_kg IS DISTINCT FROM OLD.weight_kg
        OR NEW.item_count IS DISTINCT FROM OLD.item_count OR NEW.partner_id IS DISTINCT FROM OLD.partner_id)
       AND EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = OLD.id) THEN
      RAISE EXCEPTION 'Order sudah disetor ke mitra; koreksi lewat penyesuaian setoran';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' AND NOT v_bypass THEN
    NEW.staff_id := auth.uid();
    NEW.status := 'MENUNGGU_APPROVAL_MITRA';
    NEW.wadiah_used := 0;
    NEW.payment_id := NULL;
    NEW.paid_at := NULL;
    NEW.midtrans_order_id := NULL;
    NEW.legacy_id := NULL;
    IF NEW.student_id IS NULL THEN
      RAISE EXCEPTION 'Siswa wajib dipilih';
    END IF;
    -- Kelas aktif saat order dibuat (untuk laporan per kelas).
    SELECT k.nama INTO NEW.class_snapshot
    FROM public.kelas_siswa ks
    JOIN public.kelas k ON k.id = ks.kelas_id
    LEFT JOIN public.tahun_ajaran ta ON ta.id = ks.tahun_ajaran_id
    WHERE ks.siswa_id = NEW.student_id AND COALESCE(ks.aktif, true)
    ORDER BY ta.tanggal_mulai DESC NULLS LAST
    LIMIT 1;
  END IF;

  -- Data impor memakai harga tersimpan; selain itu harga dihitung ulang dari tabel.
  IF v_bypass AND TG_OP = 'INSERT' AND NEW.legacy_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.category = OLD.category
     AND NEW.weight_kg IS NOT DISTINCT FROM OLD.weight_kg
     AND NEW.item_count IS NOT DISTINCT FROM OLD.item_count THEN
    RETURN NEW;
  END IF;

  SELECT * INTO p FROM public.laundry_prices WHERE category = NEW.category;
  IF NOT FOUND OR NOT p.is_active THEN
    RAISE EXCEPTION 'Harga kategori % belum ada atau nonaktif', NEW.category;
  END IF;
  SELECT * INTO s FROM public.laundry_settings WHERE id = 1;

  IF p.unit_name = 'kg' THEN
    v_qty := COALESCE(NEW.weight_kg, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Berat (kg) harus lebih dari 0'; END IF;
    NEW.item_count := NULL;
  ELSE
    v_qty := COALESCE(NEW.item_count, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Jumlah item harus lebih dari 0'; END IF;
    NEW.weight_kg := NULL;
  END IF;

  NEW.price_per_unit := p.price_per_unit;
  NEW.total_price := round(p.price_per_unit * v_qty);
  IF p.unit_name = 'kg' THEN
    NEW.yayasan_share := round(s.kiloan_yayasan_per_kg * v_qty);
    NEW.vendor_share := NEW.total_price - NEW.yayasan_share;
  ELSE
    NEW.yayasan_share := round(NEW.total_price * s.non_kiloan_yayasan_percent / 100);
    NEW.vendor_share := NEW.total_price - NEW.yayasan_share;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER laundry_orders_before_write
BEFORE INSERT OR UPDATE ON public.laundry_orders
FOR EACH ROW EXECUTE FUNCTION public.laundry_orders_before_write();

CREATE OR REPLACE FUNCTION public.laundry_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE TRIGGER laundry_orders_touch BEFORE UPDATE ON public.laundry_orders
FOR EACH ROW EXECUTE FUNCTION public.laundry_touch_updated_at();
CREATE TRIGGER laundry_partners_touch BEFORE UPDATE ON public.laundry_partners
FOR EACH ROW EXECUTE FUNCTION public.laundry_touch_updated_at();

-- Order yang ditolak mitra boleh diubah lalu diajukan ulang (kembali menunggu mitra).
-- ─── Mitra: setujui/tolak ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.laundry_review_orders(
  p_order_ids uuid[], p_approve boolean, p_reason text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role text := public.laundry_current_role();
  v_partner uuid;
  v_count integer;
BEGIN
  IF v_role = 'laundry_mitra' THEN
    SELECT id INTO v_partner FROM public.laundry_partners WHERE user_id = auth.uid() AND is_active;
    IF v_partner IS NULL THEN RAISE EXCEPTION 'Akun ini belum terhubung ke mitra laundry'; END IF;
  ELSIF NOT public.laundry_is_manager() THEN
    RAISE EXCEPTION 'Akses ditolak';
  END IF;
  IF NOT p_approve AND COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'Alasan penolakan wajib diisi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.laundry_orders o WHERE o.id = ANY(p_order_ids)
             AND (o.status <> 'MENUNGGU_APPROVAL_MITRA' OR (v_partner IS NOT NULL AND o.partner_id <> v_partner))) THEN
    RAISE EXCEPTION 'Ada order yang bukan milik mitra ini atau tidak lagi menunggu persetujuan';
  END IF;

  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET
    status = CASE WHEN p_approve THEN 'DISETUJUI_MITRA' ELSE 'DITOLAK_MITRA' END,
    approved_by = auth.uid(), approved_at = now(),
    rejection_reason = CASE WHEN p_approve THEN NULL ELSE btrim(p_reason) END
  WHERE id = ANY(p_order_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('laundry.bypass', 'off', true);
  RETURN v_count;
END $$;

-- Order ditolak bisa diajukan ulang setelah diperbaiki petugas.
CREATE OR REPLACE FUNCTION public.laundry_resubmit_order(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.laundry_is_staff() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET status = 'MENUNGGU_APPROVAL_MITRA', rejection_reason = NULL,
    approved_by = NULL, approved_at = NULL
  WHERE id = p_order_id AND status = 'DITOLAK_MITRA';
  IF NOT FOUND THEN RAISE EXCEPTION 'Order tidak ditemukan atau tidak berstatus ditolak'; END IF;
  PERFORM set_config('laundry.bypass', 'off', true);
END $$;

CREATE OR REPLACE FUNCTION public.laundry_cancel_order(p_order_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.laundry_is_staff() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN RAISE EXCEPTION 'Alasan pembatalan wajib diisi'; END IF;
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET status = 'DIBATALKAN', cancelled_by = auth.uid(),
    cancelled_at = now(), cancel_reason = btrim(p_reason)
  WHERE id = p_order_id
    AND status IN ('DRAFT','MENUNGGU_APPROVAL_MITRA','DITOLAK_MITRA','DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN')
    AND wadiah_used = 0 AND midtrans_order_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = p_order_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order tidak bisa dibatalkan (sudah dibayar, sedang dibayar online, sudah disetor ke mitra, atau tidak ditemukan)';
  END IF;
  PERFORM set_config('laundry.bypass', 'off', true);
END $$;

-- ─── Wadiah ──────────────────────────────────────────────────────────────────

-- Mutasi saldo Wadiah satu siswa (internal; dipanggil fungsi lain).
CREATE OR REPLACE FUNCTION public.laundry_wadiah_apply(
  p_student_id uuid, p_type text, p_amount integer, p_method text,
  p_order_id uuid, p_payment_id uuid, p_notes text, p_jurnal_id uuid
) RETURNS public.laundry_wadiah_transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before integer;
  v_after integer;
  v_tx public.laundry_wadiah_transactions;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Nominal Wadiah harus lebih dari 0'; END IF;
  INSERT INTO public.laundry_wadiah_balances (student_id) VALUES (p_student_id)
  ON CONFLICT (student_id) DO NOTHING;
  SELECT balance INTO v_before FROM public.laundry_wadiah_balances WHERE student_id = p_student_id FOR UPDATE;

  IF p_type IN ('deposit','change_deposit','refund') THEN
    v_after := v_before + p_amount;
  ELSIF p_type IN ('payment','reversal') THEN
    IF v_before < p_amount THEN
      RAISE EXCEPTION 'Saldo Wadiah tidak cukup. Saldo Rp %, dibutuhkan Rp %', v_before, p_amount;
    END IF;
    v_after := v_before - p_amount;
  ELSIF p_type = 'sedekah' THEN
    v_after := v_before;
  ELSE
    RAISE EXCEPTION 'Jenis transaksi Wadiah tidak dikenal: %', p_type;
  END IF;

  INSERT INTO public.laundry_wadiah_transactions (student_id, transaction_type, amount, balance_before,
    balance_after, method, order_id, payment_id, notes, processed_by, jurnal_id)
  VALUES (p_student_id, p_type, p_amount, v_before, v_after, p_method, p_order_id, p_payment_id,
    p_notes, auth.uid(), p_jurnal_id)
  RETURNING * INTO v_tx;

  UPDATE public.laundry_wadiah_balances SET
    balance = v_after,
    total_deposited = total_deposited + CASE WHEN p_type IN ('deposit','change_deposit') THEN p_amount
                                              WHEN p_type = 'reversal' THEN -p_amount ELSE 0 END,
    total_used = total_used + CASE WHEN p_type = 'payment' THEN p_amount ELSE 0 END,
    total_sedekah = total_sedekah + CASE WHEN p_type = 'sedekah' THEN p_amount ELSE 0 END,
    last_transaction_at = now(), updated_at = now()
  WHERE student_id = p_student_id;
  RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION public.laundry_wadiah_deposit(
  p_student_id uuid, p_amount integer, p_method text, p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tx public.laundry_wadiah_transactions;
  v_jurnal uuid;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_nama text;
BEGIN
  IF NOT public.laundry_is_cashier() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  IF p_method NOT IN ('tunai','transfer') THEN RAISE EXCEPTION 'Metode setor tidak dikenal'; END IF;
  IF NOT (SELECT wadiah_enabled FROM public.laundry_settings WHERE id = 1) THEN
    RAISE EXCEPTION 'Wadiah sedang dinonaktifkan';
  END IF;
  SELECT nama INTO v_nama FROM public.siswa WHERE id = p_student_id;
  IF v_nama IS NULL THEN RAISE EXCEPTION 'Siswa tidak ditemukan'; END IF;

  v_jurnal := public.laundry_post_journal(v_today,
    'SETOR WADIAH LAUNDRY ' || upper(v_nama), 'laundry-wadiah',
    jsonb_build_array(
      jsonb_build_object('setting','laundry_kas','debit',p_amount,'kredit',0),
      jsonb_build_object('setting','laundry_titipan_wadiah','debit',0,'kredit',p_amount)));
  v_tx := public.laundry_wadiah_apply(p_student_id, 'deposit', p_amount, p_method, NULL, NULL,
    NULLIF(btrim(p_notes), ''), v_jurnal);
  RETURN jsonb_build_object('transaction_id', v_tx.id, 'balance_after', v_tx.balance_after, 'jurnal_id', v_jurnal);
END $$;

-- Membatalkan setoran manual yang salah input (saldo harus masih cukup).
CREATE OR REPLACE FUNCTION public.laundry_wadiah_reverse_deposit(p_transaction_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.laundry_wadiah_transactions;
  v_tx public.laundry_wadiah_transactions;
  v_jurnal uuid;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  IF NOT public.laundry_is_manager() THEN RAISE EXCEPTION 'Hanya pengelola yang dapat membatalkan setoran'; END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN RAISE EXCEPTION 'Alasan wajib diisi'; END IF;
  SELECT * INTO t FROM public.laundry_wadiah_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND OR t.transaction_type <> 'deposit' OR t.student_id IS NULL THEN
    RAISE EXCEPTION 'Hanya setoran Wadiah yang bisa dibatalkan';
  END IF;
  IF EXISTS (SELECT 1 FROM public.laundry_wadiah_transactions WHERE reverses_id = t.id) THEN
    RAISE EXCEPTION 'Setoran ini sudah dibatalkan';
  END IF;
  v_jurnal := public.laundry_post_journal(v_today, 'BATAL SETOR WADIAH LAUNDRY: ' || btrim(p_reason),
    'laundry-wadiah',
    jsonb_build_array(
      jsonb_build_object('setting','laundry_titipan_wadiah','debit',t.amount,'kredit',0),
      jsonb_build_object('setting','laundry_kas','debit',0,'kredit',t.amount)));
  v_tx := public.laundry_wadiah_apply(t.student_id, 'reversal', t.amount, t.method, NULL, NULL,
    'Pembatalan setoran: ' || btrim(p_reason), v_jurnal);
  UPDATE public.laundry_wadiah_transactions SET reverses_id = t.id WHERE id = v_tx.id;
  RETURN jsonb_build_object('transaction_id', v_tx.id, 'balance_after', v_tx.balance_after);
END $$;

-- ─── Pembayaran ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.laundry_next_receipt_number(p_date date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_prefix text := 'LDR-' || to_char(p_date, 'YYMMDD') || '-';
  v_n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('laundry_receipt'));
  SELECT COALESCE(max(substring(receipt_number FROM length(v_prefix) + 1)::int), 0) + 1 INTO v_n
  FROM public.laundry_payments WHERE receipt_number LIKE v_prefix || '%';
  RETURN v_prefix || lpad(v_n::text, 4, '0');
END $$;

-- Inti pelunasan: kunci order, validasi, catat pembayaran, Wadiah, jurnal.
CREATE OR REPLACE FUNCTION public.laundry_settle_orders(
  p_order_ids uuid[], p_channel text, p_method text, p_wadiah_use integer,
  p_round_down boolean, p_cash_received integer, p_change_to_wadiah boolean,
  p_midtrans_order_id text, p_payment_type text, p_paid_at timestamptz
) RETURNS public.laundry_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.laundry_settings;
  o record;
  v_student uuid;
  v_count integer := 0;
  v_total integer := 0;
  v_due integer;
  v_discount integer := 0;
  v_change integer := 0;
  v_change_wadiah integer := 0;
  v_cash_in integer := 0;
  v_pay public.laundry_payments;
  v_date date := (p_paid_at AT TIME ZONE 'Asia/Jakarta')::date;
  v_jurnal uuid;
  v_nama text;
  v_debit_setting text;
  v_remaining_wadiah integer;
  v_part integer;
BEGIN
  SELECT * INTO s FROM public.laundry_settings WHERE id = 1;
  IF p_order_ids IS NULL OR cardinality(p_order_ids) = 0 THEN RAISE EXCEPTION 'Pilih minimal satu tagihan'; END IF;

  FOR o IN SELECT * FROM public.laundry_orders WHERE id = ANY(p_order_ids) ORDER BY laundry_date, id FOR UPDATE LOOP
    IF o.status NOT IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN') THEN
      RAISE EXCEPTION 'Order tanggal % tidak dalam status siap dibayar (%)', o.laundry_date, o.status;
    END IF;
    IF o.student_id IS NULL THEN RAISE EXCEPTION 'Order belum dipetakan ke siswa Hijrah'; END IF;
    IF v_student IS NULL THEN v_student := o.student_id;
    ELSIF v_student <> o.student_id THEN RAISE EXCEPTION 'Semua tagihan harus milik satu siswa'; END IF;
    IF p_channel <> 'midtrans' AND o.midtrans_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'Order sedang dalam proses bayar online; tunggu sampai selesai atau kedaluwarsa';
    END IF;
    IF p_channel = 'midtrans' AND o.midtrans_order_id IS DISTINCT FROM p_midtrans_order_id THEN
      RAISE EXCEPTION 'Order tidak terkait transaksi online ini';
    END IF;
    v_total := v_total + o.total_price - o.wadiah_used;
    v_count := v_count + 1;
  END LOOP;
  IF v_count <> cardinality(p_order_ids) THEN RAISE EXCEPTION 'Sebagian tagihan tidak ditemukan'; END IF;

  p_wadiah_use := COALESCE(p_wadiah_use, 0);
  IF p_wadiah_use < 0 OR p_wadiah_use > v_total THEN RAISE EXCEPTION 'Pemakaian Wadiah tidak valid'; END IF;
  v_due := v_total - p_wadiah_use;

  IF p_round_down THEN
    IF p_method <> 'tunai' THEN RAISE EXCEPTION 'Pembulatan hanya untuk pembayaran tunai'; END IF;
    v_discount := v_due - (floor(v_due::numeric / s.rounding_multiple) * s.rounding_multiple)::int;
    v_due := v_due - v_discount;
  END IF;

  IF p_channel = 'kasir' THEN
    IF COALESCE(p_cash_received, 0) < v_due THEN
      RAISE EXCEPTION 'Uang diterima kurang dari yang harus dibayar (Rp %)', v_due;
    END IF;
    v_change := p_cash_received - v_due;
    IF p_change_to_wadiah THEN v_change_wadiah := v_change; END IF;
    v_cash_in := v_due + v_change_wadiah;
    v_debit_setting := 'laundry_kas';
  ELSIF p_channel = 'portal_wadiah' THEN
    IF v_due <> 0 THEN RAISE EXCEPTION 'Saldo Wadiah harus menutup seluruh tagihan'; END IF;
    v_cash_in := 0;
  ELSIF p_channel = 'midtrans' THEN
    v_cash_in := v_due;
    v_debit_setting := 'bank_midtrans';
  ELSE
    RAISE EXCEPTION 'Saluran pembayaran tidak dikenal';
  END IF;

  INSERT INTO public.laundry_payments (receipt_number, student_id, channel, method, total_bill, wadiah_used,
    rounding_discount, amount_due, cash_received, change_amount, change_to_wadiah, midtrans_order_id,
    payment_type, paid_at, cashier_id)
  VALUES (public.laundry_next_receipt_number(v_date), v_student, p_channel, p_method, v_total, p_wadiah_use,
    v_discount, v_due, CASE WHEN p_channel = 'kasir' THEN p_cash_received ELSE v_due END, v_change,
    v_change_wadiah, p_midtrans_order_id, p_payment_type, p_paid_at, auth.uid())
  RETURNING * INTO v_pay;

  SELECT nama INTO v_nama FROM public.siswa WHERE id = v_student;
  v_jurnal := public.laundry_post_journal(v_date,
    'PEMBAYARAN LAUNDRY ' || upper(v_nama) || ' ' || v_pay.receipt_number, v_pay.receipt_number,
    jsonb_build_array(
      jsonb_build_object('setting', COALESCE(v_debit_setting,'laundry_kas'), 'debit', v_cash_in, 'kredit', 0),
      jsonb_build_object('setting','laundry_titipan_wadiah','debit',p_wadiah_use,'kredit',0,'keterangan','Wadiah dipakai'),
      jsonb_build_object('setting','laundry_potongan','debit',v_discount,'kredit',0,'keterangan','Potongan pembulatan (sedekah)'),
      jsonb_build_object('setting','laundry_pendapatan','debit',0,'kredit',v_total),
      jsonb_build_object('setting','laundry_titipan_wadiah','debit',0,'kredit',v_change_wadiah,'keterangan','Kembalian disimpan sebagai Wadiah')));
  UPDATE public.laundry_payments SET jurnal_id = v_jurnal WHERE id = v_pay.id;
  v_pay.jurnal_id := v_jurnal;

  IF p_wadiah_use > 0 THEN
    PERFORM public.laundry_wadiah_apply(v_student, 'payment', p_wadiah_use, NULL, NULL, v_pay.id,
      'Pembayaran laundry ' || v_pay.receipt_number, v_jurnal);
  END IF;
  IF v_discount > 0 THEN
    PERFORM public.laundry_wadiah_apply(v_student, 'sedekah', v_discount, NULL, NULL, v_pay.id,
      'Pembulatan ke bawah ' || v_pay.receipt_number, v_jurnal);
  END IF;
  IF v_change_wadiah > 0 THEN
    PERFORM public.laundry_wadiah_apply(v_student, 'change_deposit', v_change_wadiah, p_method, NULL, v_pay.id,
      'Kembalian ' || v_pay.receipt_number, v_jurnal);
  END IF;

  -- Rincian per order: Wadiah dan potongan dibagi berurutan.
  v_remaining_wadiah := p_wadiah_use;
  PERFORM set_config('laundry.bypass', 'on', true);
  FOR o IN SELECT * FROM public.laundry_orders WHERE id = ANY(p_order_ids) ORDER BY laundry_date, id LOOP
    v_part := LEAST(v_remaining_wadiah, o.total_price - o.wadiah_used);
    v_remaining_wadiah := v_remaining_wadiah - v_part;
    UPDATE public.laundry_orders SET status = 'DIBAYAR', payment_id = v_pay.id, paid_at = p_paid_at,
      paid_by = auth.uid(), payment_method = p_method,
      wadiah_used = o.wadiah_used + v_part,
      paid_amount = o.total_price - o.wadiah_used - v_part
    WHERE id = o.id;
  END LOOP;
  PERFORM set_config('laundry.bypass', 'off', true);
  RETURN v_pay;
END $$;
REVOKE ALL ON FUNCTION public.laundry_settle_orders(uuid[],text,text,integer,boolean,integer,boolean,text,text,timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.laundry_cashier_pay(
  p_order_ids uuid[], p_method text, p_cash_received integer,
  p_wadiah_use integer DEFAULT 0, p_round_down boolean DEFAULT false,
  p_change_to_wadiah boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.laundry_payments;
BEGIN
  IF NOT public.laundry_is_cashier() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  IF p_method NOT IN ('tunai','transfer') THEN RAISE EXCEPTION 'Metode bayar tidak dikenal'; END IF;
  v := public.laundry_settle_orders(p_order_ids, 'kasir', p_method, p_wadiah_use, p_round_down,
    p_cash_received, p_change_to_wadiah, NULL, NULL, now());
  RETURN to_jsonb(v);
END $$;

-- Orang tua: bayar penuh dengan saldo Wadiah.
CREATE OR REPLACE FUNCTION public.laundry_parent_pay_with_wadiah(p_order_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.laundry_payments;
  v_student uuid;
  v_total integer;
BEGIN
  SELECT min(student_id::text)::uuid, sum(total_price - wadiah_used) INTO v_student, v_total
  FROM public.laundry_orders WHERE id = ANY(p_order_ids);
  IF v_student IS NULL OR NOT public.is_ortu_of(auth.uid(), v_student) THEN
    RAISE EXCEPTION 'Akses ditolak';
  END IF;
  v := public.laundry_settle_orders(p_order_ids, 'portal_wadiah', 'wadiah', v_total, false,
    0, false, NULL, NULL, now());
  RETURN to_jsonb(v);
END $$;

-- Dipanggil server (service_role) saat notifikasi Midtrans settlement terverifikasi.
CREATE OR REPLACE FUNCTION public.laundry_settle_midtrans(
  p_order_id text, p_gross_amount integer, p_payment_type text, p_paid_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  sess public.laundry_midtrans_sessions;
  v public.laundry_payments;
BEGIN
  SELECT * INTO sess FROM public.laundry_midtrans_sessions WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sesi pembayaran laundry % tidak ditemukan', p_order_id; END IF;
  IF sess.status = 'paid' THEN
    RETURN jsonb_build_object('already_paid', true, 'payment_id', sess.payment_id);
  END IF;
  IF p_gross_amount < sess.amount THEN
    RAISE EXCEPTION 'Nominal Midtrans % kurang dari tagihan %', p_gross_amount, sess.amount;
  END IF;
  v := public.laundry_settle_orders(sess.laundry_order_ids, 'midtrans', 'qris', 0, false,
    sess.amount, false, p_order_id, p_payment_type, p_paid_at);
  IF v.amount_due <> sess.amount THEN
    RAISE EXCEPTION 'Tagihan berubah sejak checkout (sekarang %, sesi %)', v.amount_due, sess.amount;
  END IF;
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET admin_fee = 0 WHERE payment_id = v.id;
  PERFORM set_config('laundry.bypass', 'off', true);
  UPDATE public.laundry_midtrans_sessions SET status = 'paid', payment_id = v.id, updated_at = now()
  WHERE order_id = p_order_id;
  RETURN jsonb_build_object('already_paid', false, 'payment_id', v.id);
END $$;
REVOKE ALL ON FUNCTION public.laundry_settle_midtrans(text,integer,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.laundry_settle_midtrans(text,integer,text,timestamptz) TO service_role;

-- Dipanggil server (service_role) saat checkout portal: kunci order ke sesi Midtrans.
CREATE OR REPLACE FUNCTION public.laundry_open_midtrans_session(
  p_user_id uuid, p_order_ids uuid[], p_order_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o record;
  v_student uuid;
  v_amount integer := 0;
  v_n integer := 0;
BEGIN
  IF NOT (SELECT parent_online_payment_enabled FROM public.laundry_settings WHERE id = 1) THEN
    RAISE EXCEPTION 'Pembayaran online laundry sedang dinonaktifkan';
  END IF;
  -- Lepaskan kunci sesi lama yang sudah kedaluwarsa (lebih dari 24 jam).
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders lo SET midtrans_order_id = NULL
  FROM public.laundry_midtrans_sessions ms
  WHERE lo.midtrans_order_id = ms.order_id AND lo.id = ANY(p_order_ids)
    AND ms.status = 'pending' AND ms.created_at < now() - interval '24 hours'
    AND lo.status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN');

  FOR o IN SELECT * FROM public.laundry_orders WHERE id = ANY(p_order_ids) ORDER BY id FOR UPDATE LOOP
    IF o.status NOT IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN') THEN
      RAISE EXCEPTION 'Ada tagihan yang tidak lagi bisa dibayar';
    END IF;
    IF o.midtrans_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'Ada tagihan yang sedang menunggu pembayaran online lain';
    END IF;
    IF v_student IS NULL THEN v_student := o.student_id;
    ELSIF v_student <> o.student_id THEN RAISE EXCEPTION 'Satu pembayaran hanya untuk satu anak'; END IF;
    v_amount := v_amount + o.total_price - o.wadiah_used;
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 OR v_n <> cardinality(p_order_ids) THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;
  IF NOT public.is_ortu_of(p_user_id, v_student) THEN RAISE EXCEPTION 'Akses ditolak'; END IF;

  INSERT INTO public.laundry_midtrans_sessions (order_id, user_id, student_id, laundry_order_ids, amount)
  VALUES (p_order_id, p_user_id, v_student, p_order_ids, v_amount);
  UPDATE public.laundry_orders SET midtrans_order_id = p_order_id, status = 'MENUNGGU_PEMBAYARAN'
  WHERE id = ANY(p_order_ids);
  PERFORM set_config('laundry.bypass', 'off', true);
  RETURN jsonb_build_object('order_id', p_order_id, 'amount', v_amount, 'student_id', v_student);
END $$;
REVOKE ALL ON FUNCTION public.laundry_open_midtrans_session(uuid,uuid[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.laundry_open_midtrans_session(uuid,uuid[],text) TO service_role;

-- Sesi gagal/kedaluwarsa: lepaskan order supaya bisa dibayar ulang.
CREATE OR REPLACE FUNCTION public.laundry_release_midtrans_session(p_order_id text, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_status NOT IN ('expired','failed','cancelled') THEN RAISE EXCEPTION 'Status tidak valid'; END IF;
  UPDATE public.laundry_midtrans_sessions SET status = p_status, updated_at = now()
  WHERE order_id = p_order_id AND status = 'pending';
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET midtrans_order_id = NULL
  WHERE midtrans_order_id = p_order_id AND status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN');
  PERFORM set_config('laundry.bypass', 'off', true);
END $$;
REVOKE ALL ON FUNCTION public.laundry_release_midtrans_session(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.laundry_release_midtrans_session(text,text) TO service_role;

-- ─── Setoran bagi hasil mitra ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.laundry_record_partner_settlement(
  p_partner_id uuid, p_period_end date, p_paid_on date,
  p_adjustment integer DEFAULT 0, p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_count integer;
  v_share integer;
  v_start date;
  v_jurnal uuid;
  v_nama text;
BEGIN
  IF NOT public.laundry_is_manager() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  SELECT name INTO v_nama FROM public.laundry_partners WHERE id = p_partner_id;
  IF v_nama IS NULL THEN RAISE EXCEPTION 'Mitra tidak ditemukan'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('laundry_settlement_' || p_partner_id::text));

  SELECT count(*), COALESCE(sum(o.vendor_share), 0), min(o.laundry_date) INTO v_count, v_share, v_start
  FROM public.laundry_orders o
  WHERE o.partner_id = p_partner_id AND o.status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN','DIBAYAR','SELESAI')
    AND o.laundry_date <= p_period_end
    AND NOT EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = o.id);
  IF v_count = 0 THEN RAISE EXCEPTION 'Tidak ada order disetujui yang belum disetor sampai tanggal itu'; END IF;
  IF v_share + COALESCE(p_adjustment, 0) < 0 THEN RAISE EXCEPTION 'Penyesuaian terlalu besar'; END IF;
  IF COALESCE(p_adjustment, 0) <> 0 AND COALESCE(btrim(p_notes), '') = '' THEN
    RAISE EXCEPTION 'Catatan wajib diisi bila ada penyesuaian';
  END IF;

  v_jurnal := public.laundry_post_journal(p_paid_on,
    'BAGI HASIL LAUNDRY ' || to_char(v_start, 'DD/MM/YYYY') || ' - ' || to_char(p_period_end, 'DD/MM/YYYY') || ' ' || upper(v_nama),
    'laundry-mitra',
    jsonb_build_array(
      jsonb_build_object('setting','laundry_beban_mitra','debit',v_share + COALESCE(p_adjustment,0),'kredit',0),
      jsonb_build_object('setting','laundry_kas','debit',0,'kredit',v_share + COALESCE(p_adjustment,0))));

  INSERT INTO public.laundry_partner_settlements (partner_id, period_start, period_end, order_count,
    vendor_share_total, adjustment, amount_paid, paid_on, notes, recorded_by, jurnal_id)
  VALUES (p_partner_id, v_start, p_period_end, v_count, v_share, COALESCE(p_adjustment, 0),
    v_share + COALESCE(p_adjustment, 0), p_paid_on, NULLIF(btrim(p_notes), ''), auth.uid(), v_jurnal)
  RETURNING id INTO v_id;

  INSERT INTO public.laundry_partner_settlement_lines (settlement_id, order_id, vendor_share)
  SELECT v_id, o.id, o.vendor_share FROM public.laundry_orders o
  WHERE o.partner_id = p_partner_id AND o.status IN ('DISETUJUI_MITRA','MENUNGGU_PEMBAYARAN','DIBAYAR','SELESAI') AND o.laundry_date <= p_period_end
    AND NOT EXISTS (SELECT 1 FROM public.laundry_partner_settlement_lines l WHERE l.order_id = o.id);

  RETURN jsonb_build_object('settlement_id', v_id, 'order_count', v_count, 'amount_paid', v_share + COALESCE(p_adjustment,0), 'jurnal_id', v_jurnal);
END $$;

-- Pemetaan manual siswa lama ke siswa Hijrah (memindahkan order/Wadiah yang tertahan).
CREATE OR REPLACE FUNCTION public.laundry_map_legacy_student(p_legacy_student_id uuid, p_siswa_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_orders integer; v_tx integer;
BEGIN
  IF NOT public.laundry_is_manager() THEN RAISE EXCEPTION 'Akses ditolak'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.siswa WHERE id = p_siswa_id) THEN RAISE EXCEPTION 'Siswa tidak ditemukan'; END IF;
  UPDATE public.laundry_student_map SET siswa_id = p_siswa_id, match_method = 'manual',
    matched_by = auth.uid(), matched_at = now()
  WHERE legacy_student_id = p_legacy_student_id AND siswa_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data siswa lama tidak ditemukan atau sudah dipetakan'; END IF;
  PERFORM set_config('laundry.bypass', 'on', true);
  UPDATE public.laundry_orders SET student_id = p_siswa_id
  WHERE legacy_student_id = p_legacy_student_id AND student_id IS NULL;
  GET DIAGNOSTICS v_orders = ROW_COUNT;
  PERFORM set_config('laundry.bypass', 'off', true);
  UPDATE public.laundry_wadiah_transactions SET student_id = p_siswa_id
  WHERE legacy_student_id = p_legacy_student_id AND student_id IS NULL;
  GET DIAGNOSTICS v_tx = ROW_COUNT;
  -- Saldo Wadiah siswa lama yang tertahan dipindah dari transaksi terakhirnya.
  INSERT INTO public.laundry_wadiah_balances (student_id, balance, total_deposited, total_used, total_sedekah, last_transaction_at)
  SELECT p_siswa_id,
    COALESCE((SELECT balance_after FROM public.laundry_wadiah_transactions t
              WHERE t.legacy_student_id = p_legacy_student_id AND t.transaction_type <> 'sedekah'
              ORDER BY t.created_at DESC, t.id DESC LIMIT 1), 0),
    0, 0, 0, now()
  WHERE EXISTS (SELECT 1 FROM public.laundry_wadiah_transactions t WHERE t.legacy_student_id = p_legacy_student_id)
  ON CONFLICT (student_id) DO NOTHING;
  RETURN jsonb_build_object('orders', v_orders, 'wadiah_transactions', v_tx);
END $$;

-- ─── RLS dan hak akses ───────────────────────────────────────────────────────

ALTER TABLE public.laundry_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_student_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_wadiah_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_wadiah_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_partner_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_partner_settlement_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_midtrans_sessions ENABLE ROW LEVEL SECURITY;

-- Pengaturan & harga: semua pengguna login boleh baca (dipakai portal); ubah hanya pengelola.
CREATE POLICY laundry_settings_read ON public.laundry_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY laundry_settings_update ON public.laundry_settings FOR UPDATE TO authenticated
  USING (public.laundry_is_manager()) WITH CHECK (public.laundry_is_manager());
CREATE POLICY laundry_prices_read ON public.laundry_prices FOR SELECT TO authenticated USING (true);
CREATE POLICY laundry_prices_write ON public.laundry_prices FOR UPDATE TO authenticated
  USING (public.laundry_is_manager()) WITH CHECK (public.laundry_is_manager());

CREATE POLICY laundry_partners_read ON public.laundry_partners FOR SELECT TO authenticated
  USING (public.laundry_is_staff() OR user_id = auth.uid());
CREATE POLICY laundry_partners_insert ON public.laundry_partners FOR INSERT TO authenticated
  WITH CHECK (public.laundry_is_manager());
CREATE POLICY laundry_partners_update ON public.laundry_partners FOR UPDATE TO authenticated
  USING (public.laundry_is_manager()) WITH CHECK (public.laundry_is_manager());

CREATE POLICY laundry_student_map_read ON public.laundry_student_map FOR SELECT TO authenticated
  USING (public.laundry_is_manager());

CREATE POLICY laundry_orders_read ON public.laundry_orders FOR SELECT TO authenticated USING (
  public.laundry_is_staff()
  OR partner_id IN (SELECT id FROM public.laundry_partners WHERE user_id = auth.uid())
  OR (student_id IS NOT NULL AND public.is_ortu_of(auth.uid(), student_id)));
CREATE POLICY laundry_orders_insert ON public.laundry_orders FOR INSERT TO authenticated
  WITH CHECK (public.laundry_is_staff());
-- Ubah data order (jumlah/kategori/catatan) hanya sebelum dibayar; pemicu menjaga sisanya.
CREATE POLICY laundry_orders_update ON public.laundry_orders FOR UPDATE TO authenticated
  USING (public.laundry_is_staff()) WITH CHECK (public.laundry_is_staff());

CREATE POLICY laundry_payments_read ON public.laundry_payments FOR SELECT TO authenticated USING (
  public.laundry_is_staff() OR public.is_ortu_of(auth.uid(), student_id));
CREATE POLICY laundry_wadiah_balances_read ON public.laundry_wadiah_balances FOR SELECT TO authenticated USING (
  public.laundry_is_staff() OR public.is_ortu_of(auth.uid(), student_id));
CREATE POLICY laundry_wadiah_tx_read ON public.laundry_wadiah_transactions FOR SELECT TO authenticated USING (
  public.laundry_is_staff() OR (student_id IS NOT NULL AND public.is_ortu_of(auth.uid(), student_id)));
CREATE POLICY laundry_settlements_read ON public.laundry_partner_settlements FOR SELECT TO authenticated USING (
  public.laundry_is_manager() OR partner_id IN (SELECT id FROM public.laundry_partners WHERE user_id = auth.uid()));
CREATE POLICY laundry_settlement_lines_read ON public.laundry_partner_settlement_lines FOR SELECT TO authenticated USING (
  public.laundry_is_manager() OR settlement_id IN (
    SELECT s.id FROM public.laundry_partner_settlements s JOIN public.laundry_partners p ON p.id = s.partner_id
    WHERE p.user_id = auth.uid()));
CREATE POLICY laundry_midtrans_sessions_read ON public.laundry_midtrans_sessions FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR public.laundry_is_manager());

REVOKE ALL ON public.laundry_settings, public.laundry_prices, public.laundry_partners, public.laundry_student_map,
  public.laundry_payments, public.laundry_orders, public.laundry_wadiah_balances, public.laundry_wadiah_transactions,
  public.laundry_partner_settlements, public.laundry_partner_settlement_lines, public.laundry_midtrans_sessions
  FROM PUBLIC, anon;
GRANT SELECT ON public.laundry_settings, public.laundry_prices, public.laundry_partners, public.laundry_student_map,
  public.laundry_payments, public.laundry_orders, public.laundry_wadiah_balances, public.laundry_wadiah_transactions,
  public.laundry_partner_settlements, public.laundry_partner_settlement_lines, public.laundry_midtrans_sessions
  TO authenticated;
GRANT UPDATE ON public.laundry_settings, public.laundry_prices TO authenticated;
GRANT INSERT, UPDATE ON public.laundry_partners TO authenticated;
GRANT INSERT, UPDATE (partner_id, category, weight_kg, item_count, laundry_date, notes) ON public.laundry_orders TO authenticated;
GRANT ALL ON public.laundry_settings, public.laundry_prices, public.laundry_partners, public.laundry_student_map,
  public.laundry_payments, public.laundry_orders, public.laundry_wadiah_balances, public.laundry_wadiah_transactions,
  public.laundry_partner_settlements, public.laundry_partner_settlement_lines, public.laundry_midtrans_sessions
  TO service_role;

-- Fungsi internal: tidak boleh dipanggil langsung oleh klien.
REVOKE ALL ON FUNCTION public.laundry_post_journal(date,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.laundry_wadiah_apply(uuid,text,integer,text,uuid,uuid,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.laundry_next_receipt_number(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.laundry_orders_before_write() FROM PUBLIC, anon, authenticated;

-- Fungsi untuk klien yang login (pemeriksaan peran di dalam fungsi).
REVOKE ALL ON FUNCTION public.laundry_current_role(), public.laundry_is_manager(), public.laundry_is_staff(),
  public.laundry_is_cashier(), public.laundry_review_orders(uuid[],boolean,text),
  public.laundry_resubmit_order(uuid), public.laundry_cancel_order(uuid,text),
  public.laundry_wadiah_deposit(uuid,integer,text,text), public.laundry_wadiah_reverse_deposit(uuid,text),
  public.laundry_cashier_pay(uuid[],text,integer,integer,boolean,boolean),
  public.laundry_parent_pay_with_wadiah(uuid[]),
  public.laundry_record_partner_settlement(uuid,date,date,integer,text),
  public.laundry_map_legacy_student(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.laundry_current_role(), public.laundry_is_manager(), public.laundry_is_staff(),
  public.laundry_is_cashier(), public.laundry_review_orders(uuid[],boolean,text),
  public.laundry_resubmit_order(uuid), public.laundry_cancel_order(uuid,text),
  public.laundry_wadiah_deposit(uuid,integer,text,text), public.laundry_wadiah_reverse_deposit(uuid,text),
  public.laundry_cashier_pay(uuid[],text,integer,integer,boolean,boolean),
  public.laundry_parent_pay_with_wadiah(uuid[]),
  public.laundry_record_partner_settlement(uuid,date,date,integer,text),
  public.laundry_map_legacy_student(uuid,uuid) TO authenticated, service_role;

-- ─── Pemilik tabel (Rustbase) ────────────────────────────────────────────────
-- Aplikasi (kunci service) terhubung sebagai <database>_admin, pemilik tabel lain,
-- yang lolos RLS karena pemilik. Tabel yang dibuat role rustbase akan terbaca kosong
-- bagi server bila tidak dipindah (lihat 20261123043000_pemilik_tabel_pengajuan_pembatalan).
DO $$
DECLARE
  v_role text := current_database() || '_admin';
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['laundry_settings','laundry_prices','laundry_partners','laundry_student_map',
    'laundry_payments','laundry_orders','laundry_wadiah_balances','laundry_wadiah_transactions',
    'laundry_partner_settlements','laundry_partner_settlement_lines','laundry_midtrans_sessions'] LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO %I', t, v_role);
  END LOOP;
END $$;
