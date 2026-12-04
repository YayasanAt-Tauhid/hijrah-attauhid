/**
 * Server functions modul Laundry.
 *
 * Bacaan staf lewat server (kunci layanan) setelah cek peran, karena peran laundry
 * tidak diberi akses baca tabel `siswa`/`kelas`. Perubahan uang tetap lewat RPC
 * SECURITY DEFINER yang dipanggil klien dengan token pengguna (auth.uid() benar),
 * kecuali checkout dan notifikasi Midtrans yang memang dijalankan server.
 */
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware, requireContext, requireRole } from "./auth";
import { createAdminClient, readEnv } from "./supabase";
import { laundryOrderId, processLaundryNotification, type LaundryNotification } from "./laundryMidtrans";
import { closeGatewaySession, isGatewayPaid, readGatewayStatus } from "./midtransGateway";
import { namaPetugasPembayaran, PETUGAS_ONLINE, PETUGAS_PORTAL, type RekapKasirLaundryRow } from "@/lib/laundryRekapKasir";
import { nomorKwitansiSetoran } from "@/lib/laundryKwitansi";
import { pesanTagihanBerurutan, pilihanMelompat, urutkanTagihanLaundry } from "@/lib/laundryUrutan";
import { isPayable, PAYABLE_STATUSES } from "@/lib/laundry";

export const LAUNDRY_MANAGERS = ["admin", "bendahara", "keuangan"];
export const LAUNDRY_STAFF = [...LAUNDRY_MANAGERS, "laundry_petugas", "laundry_kasir"];
export const LAUNDRY_CASHIERS = [...LAUNDRY_MANAGERS, "laundry_kasir"];
export const LAUNDRY_ORDER_READERS = [...LAUNDRY_STAFF, "laundry_mitra"];

type Admin = ReturnType<typeof createAdminClient>;

export interface SiswaLaundry {
  id: string;
  nama: string;
  nis: string | null;
  kelas: string | null;
}

/** Nama kelas aktif terbaru per siswa. */
async function kelasMap(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unik = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unik.length; i += 200) {
    const { data, error } = await admin
      .from("kelas_siswa")
      .select("siswa_id, aktif, kelas:kelas_id(nama), tahun_ajaran:tahun_ajaran_id(tanggal_mulai)")
      .in("siswa_id", unik.slice(i, i + 200))
      .eq("aktif", true);
    if (error) throw new Error("Gagal membaca kelas: " + error.message);
    const best = new Map<string, string>();
    for (const row of (data ?? []) as unknown as Array<{
      siswa_id: string; kelas: { nama: string } | null; tahun_ajaran: { tanggal_mulai: string | null } | null;
    }>) {
      const mulai = row.tahun_ajaran?.tanggal_mulai ?? "";
      if (!row.kelas?.nama) continue;
      if (!best.has(row.siswa_id) || mulai > best.get(row.siswa_id)!) {
        best.set(row.siswa_id, mulai);
        out.set(row.siswa_id, row.kelas.nama);
      }
    }
  }
  return out;
}

async function siswaMap(admin: Admin, ids: string[]): Promise<Map<string, SiswaLaundry>> {
  const out = new Map<string, SiswaLaundry>();
  const unik = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unik.length; i += 200) {
    const { data, error } = await admin.from("siswa").select("id, nama, nis").in("id", unik.slice(i, i + 200));
    if (error) throw new Error("Gagal membaca siswa: " + error.message);
    for (const s of data ?? []) out.set(s.id, { id: s.id, nama: s.nama?.trim() || "—", nis: s.nis ?? null, kelas: null });
  }
  const kelas = await kelasMap(admin, [...out.keys()]);
  for (const [id, k] of kelas) {
    const s = out.get(id);
    if (s) s.kelas = k;
  }
  return out;
}

async function partnerIdOfUser(admin: Admin, userId: string): Promise<string> {
  const { data } = await admin.from("laundry_partners").select("id").eq("user_id", userId).eq("is_active", true).maybeSingle();
  if (!data) throw new Error("Akun ini belum terhubung ke mitra laundry. Hubungi pengelola.");
  return data.id;
}

/** Nama petugas (nama pegawai, atau email bila tidak tertaut pegawai) per id akun. */
async function petugasNamaMap(admin: Admin, userIds: Array<string | null | undefined>): Promise<Map<string, string>> {
  const info = await petugasInfoMap(admin, userIds);
  return new Map([...info].map(([id, v]) => [id, v.nama]));
}

async function petugasInfoMap(admin: Admin, userIds: Array<string | null | undefined>): Promise<Map<string, { nama: string; pegawaiId: string | null }>> {
  const out = new Map<string, { nama: string; pegawaiId: string | null }>();
  const unik = [...new Set(userIds.filter((x): x is string => !!x))];
  for (let i = 0; i < unik.length; i += 200) {
    const { data, error } = await admin.from("users_profile")
      .select("id, email, pegawai_id, pegawai:pegawai_id(nama)").in("id", unik.slice(i, i + 200));
    if (error) throw new Error("Gagal membaca petugas: " + error.message);
    for (const u of (data ?? []) as unknown as Array<{ id: string; email: string | null; pegawai_id: string | null; pegawai: { nama: string | null } | null }>) {
      out.set(u.id, { nama: u.pegawai?.nama?.trim() || u.email || "Petugas", pegawaiId: u.pegawai_id });
    }
  }
  return out;
}

// ─── Siswa ───────────────────────────────────────────────────────────────────

export const laundryCariSiswa = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { search: string }) => d)
  .handler(async ({ data, context }): Promise<{ items: SiswaLaundry[] }> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_STAFF);
    const search = (data?.search ?? "").trim();
    if (search.length < 2) return { items: [] };
    const [byNama, byNis] = await Promise.all([
      admin.from("siswa").select("id").eq("status", "aktif").ilike("nama", `%${search}%`).limit(20),
      admin.from("siswa").select("id").eq("status", "aktif").ilike("nis", `%${search.replace(/-/g, "")}%`).limit(20),
    ]);
    if (byNama.error) throw new Error(byNama.error.message);
    if (byNis.error) throw new Error(byNis.error.message);
    const ids = [...(byNama.data ?? []), ...(byNis.data ?? [])].map((r) => r.id);
    const map = await siswaMap(admin, ids);
    return { items: [...map.values()].sort((a, b) => a.nama.localeCompare(b.nama, "id-ID")).slice(0, 20) };
  });

// ─── Order ───────────────────────────────────────────────────────────────────

export interface LaundryOrderRow {
  id: string;
  student_id: string | null;
  legacy_student_id: string | null;
  partner_id: string;
  category: string;
  weight_kg: number | null;
  item_count: number | null;
  price_per_unit: number;
  total_price: number;
  yayasan_share: number;
  vendor_share: number;
  laundry_date: string;
  notes: string | null;
  class_snapshot: string | null;
  status: string;
  rejection_reason: string | null;
  cancel_reason: string | null;
  payment_id: string | null;
  paid_at: string | null;
  payment_method: string | null;
  wadiah_used: number;
  midtrans_order_id: string | null;
  created_at: string;
  siswa: SiswaLaundry | null;
  partner_name: string;
}

export interface ListOrdersInput {
  status?: string | null;
  from?: string | null;
  to?: string | null;
  partnerId?: string | null;
  studentId?: string | null;
  page?: number;
}

const ORDER_COLUMNS =
  "id, student_id, legacy_student_id, partner_id, category, weight_kg, item_count, price_per_unit, total_price, " +
  "yayasan_share, vendor_share, laundry_date, notes, class_snapshot, status, rejection_reason, cancel_reason, " +
  "payment_id, paid_at, payment_method, wadiah_used, midtrans_order_id, created_at";

async function decorateOrders(admin: Admin, rows: Array<Record<string, unknown>>): Promise<LaundryOrderRow[]> {
  const siswa = await siswaMap(admin, rows.map((r) => r.student_id as string).filter(Boolean));
  const { data: partners } = await admin.from("laundry_partners").select("id, name");
  const pmap = new Map((partners ?? []).map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    ...(r as unknown as LaundryOrderRow),
    weight_kg: r.weight_kg == null ? null : Number(r.weight_kg),
    siswa: r.student_id ? siswa.get(r.student_id as string) ?? null : null,
    partner_name: pmap.get(r.partner_id as string) ?? "-",
  }));
}

export const laundryListOrders = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: ListOrdersInput) => d)
  .handler(async ({ data, context }): Promise<{ rows: LaundryOrderRow[]; total: number; pageSize: number }> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    const role = await requireRole(admin, userId, LAUNDRY_ORDER_READERS);
    const pageSize = 50;
    const page = Math.max(0, Number(data?.page ?? 0));
    let q = admin.from("laundry_orders").select(ORDER_COLUMNS, { count: "exact" });
    if (role === "laundry_mitra") q = q.eq("partner_id", await partnerIdOfUser(admin, userId));
    else if (data?.partnerId) q = q.eq("partner_id", data.partnerId);
    if (data?.status === "BELUM_LUNAS") q = q.in("status", ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN"]);
    else if (data?.status === "LUNAS") q = q.in("status", ["DIBAYAR", "SELESAI"]);
    else if (data?.status) q = q.eq("status", data.status);
    if (data?.from) q = q.gte("laundry_date", data.from);
    if (data?.to) q = q.lte("laundry_date", data.to);
    if (data?.studentId) q = q.eq("student_id", data.studentId);
    const { data: rows, error, count } = await q
      .order("laundry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw new Error("Gagal membaca order: " + error.message);
    return { rows: await decorateOrders(admin, (rows ?? []) as unknown as Array<Record<string, unknown>>), total: count ?? 0, pageSize };
  });

// ─── Kasir ───────────────────────────────────────────────────────────────────

export interface CashierBills {
  siswa: SiswaLaundry;
  orders: LaundryOrderRow[];
  wadiahBalance: number;
  roundingMultiple: number;
  wadiahEnabled: boolean;
}

export const laundryCashierBills = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { studentId: string }) => d)
  .handler(async ({ data, context }): Promise<CashierBills> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    const studentId = String(data?.studentId ?? "");
    const siswa = (await siswaMap(admin, [studentId])).get(studentId);
    if (!siswa) throw new Error("Siswa tidak ditemukan");
    const [{ data: orders, error }, { data: bal }, { data: settings }] = await Promise.all([
      admin.from("laundry_orders").select(ORDER_COLUMNS).eq("student_id", studentId)
        .in("status", ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN", "MENUNGGU_APPROVAL_MITRA"])
        .order("laundry_date"),
      admin.from("laundry_wadiah_balances").select("balance").eq("student_id", studentId).maybeSingle(),
      admin.from("laundry_settings").select("rounding_multiple, wadiah_enabled").eq("id", 1).single(),
    ]);
    if (error) throw new Error(error.message);
    return {
      siswa,
      orders: await decorateOrders(admin, (orders ?? []) as unknown as Array<Record<string, unknown>>),
      wadiahBalance: bal?.balance ?? 0,
      roundingMultiple: settings?.rounding_multiple ?? 500,
      wadiahEnabled: settings?.wadiah_enabled ?? true,
    };
  });

export interface LaundryReceipt {
  payment: {
    id: string; receipt_number: string; channel: string; method: string; total_bill: number; wadiah_used: number;
    rounding_discount: number; amount_due: number; cash_received: number; change_amount: number;
    change_to_wadiah: number; paid_at: string;
  };
  siswa: SiswaLaundry | null;
  orders: LaundryOrderRow[];
  cashierEmail: string | null;
  /** Nama petugas kasir; null untuk pembayaran online/portal. */
  cashierNama: string | null;
  wadiahBalanceAfter: number;
}

export const laundryReceipt = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { paymentId: string }) => d)
  .handler(async ({ data, context }): Promise<LaundryReceipt> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    const { data: payment, error } = await admin.from("laundry_payments")
      .select("id, receipt_number, channel, method, total_bill, wadiah_used, rounding_discount, amount_due, cash_received, change_amount, change_to_wadiah, paid_at, student_id, cashier_id")
      .eq("id", data.paymentId).single();
    if (error || !payment) throw new Error("Pembayaran tidak ditemukan");
    const [{ data: orders }, siswa, { data: cashier }, { data: bal }, petugas] = await Promise.all([
      admin.from("laundry_orders").select(ORDER_COLUMNS).eq("payment_id", payment.id).order("laundry_date"),
      siswaMap(admin, [payment.student_id]),
      payment.cashier_id
        ? admin.from("users_profile").select("email").eq("id", payment.cashier_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from("laundry_wadiah_balances").select("balance").eq("student_id", payment.student_id).maybeSingle(),
      petugasNamaMap(admin, [payment.cashier_id]),
    ]);
    return {
      payment,
      siswa: siswa.get(payment.student_id) ?? null,
      orders: await decorateOrders(admin, (orders ?? []) as unknown as Array<Record<string, unknown>>),
      cashierEmail: (cashier as { email: string | null } | null)?.email ?? null,
      cashierNama: payment.channel === "kasir" && payment.cashier_id ? petugas.get(payment.cashier_id) ?? null : null,
      wadiahBalanceAfter: bal?.balance ?? 0,
    };
  });

export interface RiwayatPembayaranLaundry {
  id: string;
  receipt_number: string;
  paid_at: string;
  channel: string;
  method: string;
  total_bill: number;
  wadiah_used: number;
  amount_due: number;
  order_count: number;
  petugas_nama: string;
}

/** Riwayat pembayaran tagihan laundry satu siswa (semua saluran), terbaru dulu, untuk cetak ulang kwitansi. */
export const laundryStudentPayments = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { studentId: string }) => d)
  .handler(async ({ data, context }): Promise<RiwayatPembayaranLaundry[]> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    const studentId = String(data?.studentId ?? "");
    if (!studentId) return [];
    const { data: pays, error } = await admin.from("laundry_payments")
      .select("id, receipt_number, paid_at, channel, method, total_bill, wadiah_used, amount_due, cashier_id")
      .eq("student_id", studentId).order("paid_at", { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    const rows = pays ?? [];
    if (rows.length === 0) return [];
    const [{ data: orders }, petugas] = await Promise.all([
      admin.from("laundry_orders").select("payment_id").in("payment_id", rows.map((p) => p.id)),
      petugasNamaMap(admin, rows.map((p) => (p.channel === "kasir" ? p.cashier_id : null))),
    ]);
    const jumlah = new Map<string, number>();
    for (const o of (orders ?? []) as Array<{ payment_id: string | null }>) {
      if (o.payment_id) jumlah.set(o.payment_id, (jumlah.get(o.payment_id) ?? 0) + 1);
    }
    return rows.map((p) => ({
      id: p.id, receipt_number: p.receipt_number, paid_at: p.paid_at, channel: p.channel, method: p.method,
      total_bill: p.total_bill, wadiah_used: p.wadiah_used, amount_due: p.amount_due,
      order_count: jumlah.get(p.id) ?? 0,
      petugas_nama: namaPetugasPembayaran(p.channel, p.cashier_id ? petugas.get(p.cashier_id) : null),
    }));
  });

// ─── Wadiah ──────────────────────────────────────────────────────────────────

export interface WadiahRow extends SiswaLaundry {
  balance: number;
  total_deposited: number;
  total_used: number;
  last_transaction_at: string | null;
}

export const laundryWadiahList = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { onlyPositive?: boolean }) => d)
  .handler(async ({ data, context }): Promise<{ rows: WadiahRow[]; total: number }> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    let q = admin.from("laundry_wadiah_balances").select("student_id, balance, total_deposited, total_used, last_transaction_at");
    if (data?.onlyPositive) q = q.gt("balance", 0);
    const { data: rows, error } = await q.order("balance", { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    const siswa = await siswaMap(admin, (rows ?? []).map((r) => r.student_id));
    const out = (rows ?? []).map((r) => ({
      ...(siswa.get(r.student_id) ?? { id: r.student_id, nama: "—", nis: null, kelas: null }),
      balance: r.balance, total_deposited: r.total_deposited, total_used: r.total_used,
      last_transaction_at: r.last_transaction_at,
    }));
    return { rows: out, total: out.reduce((s, r) => s + r.balance, 0) };
  });

export interface WadiahTx {
  id: string;
  transaction_type: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  method: string | null;
  notes: string | null;
  created_at: string;
  reverses_id: string | null;
  reversed: boolean;
}

export const laundryWadiahHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { studentId: string }) => d)
  .handler(async ({ data, context }): Promise<{ siswa: SiswaLaundry | null; balance: number; rows: WadiahTx[] }> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    const [{ data: rows, error }, siswa, { data: bal }] = await Promise.all([
      admin.from("laundry_wadiah_transactions")
        .select("id, transaction_type, amount, balance_before, balance_after, method, notes, created_at, reverses_id")
        .eq("student_id", data.studentId).order("created_at", { ascending: false }).limit(200),
      siswaMap(admin, [data.studentId]),
      admin.from("laundry_wadiah_balances").select("balance").eq("student_id", data.studentId).maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    const reversed = new Set((rows ?? []).map((r) => r.reverses_id).filter(Boolean));
    return {
      siswa: siswa.get(data.studentId) ?? null,
      balance: bal?.balance ?? 0,
      rows: (rows ?? []).map((r) => ({ ...r, reversed: reversed.has(r.id) })),
    };
  });

export interface LaundryDepositReceipt {
  tx: { id: string; amount: number; method: string | null; notes: string | null; created_at: string; balance_after: number };
  nomor: string;
  siswa: SiswaLaundry | null;
  petugasNama: string | null;
  reversed: boolean;
}

/** Data kwitansi setoran Saldo Wadiah (cetak/cetak ulang). */
export const laundryDepositReceipt = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { transactionId: string }) => d)
  .handler(async ({ data, context }): Promise<LaundryDepositReceipt> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_CASHIERS);
    const { data: tx, error } = await admin.from("laundry_wadiah_transactions")
      .select("id, transaction_type, amount, method, notes, created_at, balance_after, student_id, processed_by")
      .eq("id", data.transactionId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!tx || tx.transaction_type !== "deposit" || !tx.student_id) throw new Error("Setoran Wadiah tidak ditemukan");
    const [siswa, petugas, { data: rev }] = await Promise.all([
      siswaMap(admin, [tx.student_id]),
      petugasNamaMap(admin, [tx.processed_by]),
      admin.from("laundry_wadiah_transactions").select("id").eq("reverses_id", tx.id).maybeSingle(),
    ]);
    return {
      tx: { id: tx.id, amount: tx.amount, method: tx.method, notes: tx.notes, created_at: tx.created_at, balance_after: tx.balance_after },
      nomor: nomorKwitansiSetoran(tx),
      siswa: siswa.get(tx.student_id) ?? null,
      petugasNama: tx.processed_by ? petugas.get(tx.processed_by) ?? null : null,
      reversed: !!rev,
    };
  });

export interface LaundryCashierRecap {
  mode: "saya" | "semua" | "petugas";
  boleh_lihat_semua: boolean;
  petugas_opsi: Array<{ id: string; nama: string }>;
  rows: RekapKasirLaundryRow[];
}

/**
 * Rekap kasir Laundry per periode (tanggal WIB): pembayaran tagihan dan setoran
 * Wadiah. Kasir hanya melihat miliknya; pengelola boleh semua petugas, termasuk
 * pembayaran online (QRIS) dan bayar Wadiah dari portal orang tua.
 */
export const laundryCashierRecap = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { from: string; to: string; petugas?: string }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.from) || !/^\d{4}-\d{2}-\d{2}$/.test(d.to) || d.from > d.to) {
      throw new Error("Periode tidak valid");
    }
    return d;
  })
  .handler(async ({ data, context }): Promise<LaundryCashierRecap> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    const role = await requireRole(admin, userId, LAUNDRY_CASHIERS);
    const manager = LAUNDRY_MANAGERS.includes(role);
    const pilihan = data.petugas?.trim() || "saya";
    const mode: LaundryCashierRecap["mode"] = pilihan === "saya" ? "saya" : pilihan === "semua" ? "semua" : "petugas";
    if (mode !== "saya" && !manager) throw new Error("Hanya pengelola Laundry yang dapat melihat rekap petugas lain.");
    const fromTs = `${data.from}T00:00:00+07:00`;
    const toTs = `${data.to}T23:59:59.999+07:00`;

    let payQ = admin.from("laundry_payments")
      .select("id, receipt_number, paid_at, method, channel, wadiah_used, amount_due, student_id, cashier_id")
      .gte("paid_at", fromTs).lte("paid_at", toTs).order("paid_at").limit(5000);
    let txQ = admin.from("laundry_wadiah_transactions")
      .select("id, transaction_type, amount, balance_before, balance_after, method, created_at, student_id, processed_by, reverses_id")
      // Transaksi impor dari aplikasi Laundry lama tidak ikut (bukan penerimaan kasir Hijrah).
      .in("transaction_type", ["deposit", "reversal"]).is("legacy_id", null).gte("created_at", fromTs).lte("created_at", toTs).order("created_at").limit(5000);
    if (!manager) { payQ = payQ.eq("channel", "kasir").eq("cashier_id", userId); txQ = txQ.eq("processed_by", userId); }
    const [{ data: pays, error: e1 }, { data: txs, error: e2 }] = await Promise.all([payQ, txQ]);
    if (e1) throw new Error(e1.message);
    if (e2) throw new Error(e2.message);

    // Pembatalan hanya dihitung bila membatalkan setoran (bukan transaksi lain).
    const revIds = (txs ?? []).filter((t) => t.transaction_type === "reversal" && t.reverses_id).map((t) => t.reverses_id as string);
    const asal = new Map<string, { transaction_type: string; method: string | null; created_at: string }>();
    for (let i = 0; i < revIds.length; i += 200) {
      const { data: o } = await admin.from("laundry_wadiah_transactions")
        .select("id, transaction_type, method, created_at").in("id", revIds.slice(i, i + 200));
      for (const t of o ?? []) asal.set(t.id, t);
    }
    const txRows = (txs ?? []).filter((t) => t.student_id && (t.transaction_type === "deposit"
      || (t.reverses_id && asal.get(t.reverses_id)?.transaction_type === "deposit")));

    const [siswa, petugas] = await Promise.all([
      siswaMap(admin, [...(pays ?? []).map((p) => p.student_id), ...txRows.map((t) => t.student_id as string)]),
      petugasInfoMap(admin, [...(pays ?? []).map((p) => (p.channel === "kasir" ? p.cashier_id : null)), ...txRows.map((t) => t.processed_by)]),
    ]);
    const namaPetugas = (id: string | null, channel?: string) =>
      id ? petugas.get(id)?.nama ?? "Petugas" : channel === "portal_wadiah" ? PETUGAS_PORTAL : channel === "midtrans" ? PETUGAS_ONLINE : "Tanpa petugas";

    const all: RekapKasirLaundryRow[] = [
      ...(pays ?? []).map((p) => {
        const s = siswa.get(p.student_id);
        // Hanya pembayaran di loket yang punya petugas; online/portal dicatat per saluran.
        const kasirId = p.channel === "kasir" ? p.cashier_id : null;
        return {
          id: p.id, jenis: "pembayaran" as const, waktu: p.paid_at, nomor: p.receipt_number,
          siswa_nama: s?.nama ?? "-", siswa_kelas: s?.kelas ?? null, method: p.method,
          diterima: p.amount_due, wadiah_dipakai: p.wadiah_used,
          petugas_id: kasirId, petugas_nama: namaPetugas(kasirId, p.channel),
        };
      }),
      ...txRows.map((t) => {
        const s = siswa.get(t.student_id as string);
        const batal = t.transaction_type === "reversal";
        const ref = batal ? asal.get(t.reverses_id as string) : null;
        return {
          id: batal ? (t.reverses_id as string) : t.id,
          jenis: (batal ? "batal_setoran" : "setoran") as RekapKasirLaundryRow["jenis"],
          waktu: t.created_at,
          nomor: nomorKwitansiSetoran(batal && ref ? { id: t.reverses_id as string, created_at: ref.created_at } : t),
          siswa_nama: s?.nama ?? "-", siswa_kelas: s?.kelas ?? null,
          method: (batal ? ref?.method : t.method) ?? "-",
          diterima: t.balance_after - t.balance_before, wadiah_dipakai: 0,
          petugas_id: t.processed_by, petugas_nama: namaPetugas(t.processed_by),
        };
      }),
    ].sort((a, b) => a.waktu.localeCompare(b.waktu));

    const opsi = new Map<string, string>();
    for (const r of all) if (r.petugas_id) opsi.set(r.petugas_id, r.petugas_nama);
    // Petugas terpilih boleh id akun atau id pegawai (pilihan di Rekap Kasir keuangan).
    const cocok = (id: string | null, target: string) => !!id && (id === target || petugas.get(id)?.pegawaiId === target);
    const rows = mode === "semua" ? all
      : all.filter((r) => cocok(r.petugas_id, mode === "saya" ? userId : pilihan));
    return {
      mode,
      boleh_lihat_semua: manager,
      petugas_opsi: manager ? [...opsi].map(([id, nama]) => ({ id, nama })).sort((a, b) => a.nama.localeCompare(b.nama, "id")) : [],
      rows,
    };
  });

// ─── Setoran mitra ───────────────────────────────────────────────────────────

export interface PartnerSettlementSummary {
  partner_id: string;
  name: string;
  unsettled_count: number;
  unsettled_share: number;
  oldest_date: string | null;
  history: Array<{ id: string; period_start: string | null; period_end: string; order_count: number;
    amount_paid: number; adjustment: number; paid_on: string; notes: string | null; is_legacy: boolean }>;
}

export const laundryPartnerSettlements = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { periodEnd?: string | null }) => d)
  .handler(async ({ data, context }): Promise<PartnerSettlementSummary[]> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_MANAGERS);
    const { data: partners } = await admin.from("laundry_partners").select("id, name").order("name");
    const out: PartnerSettlementSummary[] = [];
    for (const p of partners ?? []) {
      // Order disetujui mitra (lunas maupun belum dibayar orang tua) yang belum masuk setoran.
      const rows: Array<{ id: string; vendor_share: number; laundry_date: string }> = [];
      for (let page = 0; ; page++) {
        let q = admin.from("laundry_orders").select("id, vendor_share, laundry_date")
          .eq("partner_id", p.id).in("status", ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN", "DIBAYAR", "SELESAI"]);
        if (data?.periodEnd) q = q.lte("laundry_date", data.periodEnd);
        const { data: chunk, error } = await q.order("id").range(page * 1000, page * 1000 + 999);
        if (error) throw new Error(error.message);
        rows.push(...(chunk ?? []));
        if (!chunk || chunk.length < 1000) break;
      }
      const settled = new Set<string>();
      for (let i = 0; i < rows.length; i += 300) {
        const { data: lines } = await admin.from("laundry_partner_settlement_lines").select("order_id")
          .in("order_id", rows.slice(i, i + 300).map((r) => r.id));
        for (const l of lines ?? []) settled.add(l.order_id);
      }
      const open = rows.filter((r) => !settled.has(r.id));
      const { data: history } = await admin.from("laundry_partner_settlements")
        .select("id, period_start, period_end, order_count, amount_paid, adjustment, paid_on, notes, is_legacy")
        .eq("partner_id", p.id).order("paid_on", { ascending: false }).limit(20);
      out.push({
        partner_id: p.id,
        name: p.name,
        unsettled_count: open.length,
        unsettled_share: open.reduce((s, r) => s + r.vendor_share, 0),
        oldest_date: open.reduce<string | null>((m, r) => (!m || r.laundry_date < m ? r.laundry_date : m), null),
        history: history ?? [],
      });
    }
    return out;
  });

// ─── Laporan ─────────────────────────────────────────────────────────────────

export interface LaundryReport {
  payments: Array<{ id: string; receipt_number: string; paid_at: string; method: string; channel: string;
    total_bill: number; wadiah_used: number; rounding_discount: number; amount_due: number; siswa: SiswaLaundry | null }>;
  byMethod: Array<{ method: string; count: number; amount_due: number; total_bill: number }>;
  totals: { total_bill: number; amount_due: number; wadiah_used: number; rounding_discount: number; deposits: number };
  arrears: Array<{ siswa: SiswaLaundry | null; legacy_student_id: string | null; count: number; amount: number; oldest: string }>;
}

export const laundryReport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { from: string; to: string }) => d)
  .handler(async ({ data, context }): Promise<LaundryReport> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_MANAGERS);
    const fromTs = `${data.from}T00:00:00+07:00`;
    const toTs = `${data.to}T23:59:59.999+07:00`;
    const { data: pays, error } = await admin.from("laundry_payments")
      .select("id, receipt_number, paid_at, method, channel, total_bill, wadiah_used, rounding_discount, amount_due, student_id")
      .gte("paid_at", fromTs).lte("paid_at", toTs).order("paid_at", { ascending: false }).limit(5000);
    if (error) throw new Error(error.message);
    const { data: deps } = await admin.from("laundry_wadiah_transactions").select("amount, transaction_type")
      .in("transaction_type", ["deposit", "reversal"]).gte("created_at", fromTs).lte("created_at", toTs).limit(5000);

    // Tunggakan: semua order belum lunas (tanpa batas tanggal).
    const unpaid: Array<{ student_id: string | null; legacy_student_id: string | null; total_price: number; wadiah_used: number; laundry_date: string }> = [];
    for (let page = 0; ; page++) {
      const { data: chunk, error: e2 } = await admin.from("laundry_orders")
        .select("student_id, legacy_student_id, total_price, wadiah_used, laundry_date")
        .in("status", ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN"]).order("id").range(page * 1000, page * 1000 + 999);
      if (e2) throw new Error(e2.message);
      unpaid.push(...(chunk ?? []));
      if (!chunk || chunk.length < 1000) break;
    }
    const siswa = await siswaMap(admin, [
      ...(pays ?? []).map((p) => p.student_id),
      ...unpaid.map((u) => u.student_id).filter((x): x is string => !!x),
    ]);
    const byMethod = new Map<string, { method: string; count: number; amount_due: number; total_bill: number }>();
    for (const p of pays ?? []) {
      const m = byMethod.get(p.method) ?? { method: p.method, count: 0, amount_due: 0, total_bill: 0 };
      m.count++; m.amount_due += p.amount_due; m.total_bill += p.total_bill;
      byMethod.set(p.method, m);
    }
    const arrears = new Map<string, { siswa: SiswaLaundry | null; legacy_student_id: string | null; count: number; amount: number; oldest: string }>();
    for (const u of unpaid) {
      const key = u.student_id ?? `legacy:${u.legacy_student_id}`;
      const a = arrears.get(key) ?? {
        siswa: u.student_id ? siswa.get(u.student_id) ?? null : null,
        legacy_student_id: u.student_id ? null : u.legacy_student_id, count: 0, amount: 0, oldest: u.laundry_date,
      };
      a.count++; a.amount += u.total_price - u.wadiah_used;
      if (u.laundry_date < a.oldest) a.oldest = u.laundry_date;
      arrears.set(key, a);
    }
    const sum = (k: "total_bill" | "amount_due" | "wadiah_used" | "rounding_discount") =>
      (pays ?? []).reduce((s, p) => s + (p[k] as number), 0);
    return {
      payments: (pays ?? []).map((p) => ({ ...p, siswa: siswa.get(p.student_id) ?? null })),
      byMethod: [...byMethod.values()],
      totals: {
        total_bill: sum("total_bill"), amount_due: sum("amount_due"), wadiah_used: sum("wadiah_used"),
        rounding_discount: sum("rounding_discount"),
        deposits: (deps ?? []).reduce((s, d) => s + (d.transaction_type === "deposit" ? d.amount : -d.amount), 0),
      },
      arrears: [...arrears.values()].sort((a, b) => b.amount - a.amount),
    };
  });

// ─── Pemetaan siswa lama ─────────────────────────────────────────────────────

export const laundryUnmappedStudents = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_MANAGERS);
    const { data, error } = await admin.from("laundry_student_map")
      .select("legacy_student_id, legacy_name, legacy_class, legacy_nik").is("siswa_id", null).order("legacy_name");
    if (error) throw new Error(error.message);
    const rows = [];
    for (const r of data ?? []) {
      const { count } = await admin.from("laundry_orders").select("id", { count: "exact", head: true })
        .eq("legacy_student_id", r.legacy_student_id).is("student_id", null)
        .in("status", ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN"]);
      rows.push({ ...r, unpaid_orders: count ?? 0 });
    }
    return rows;
  });

// ─── Portal: checkout QRIS ───────────────────────────────────────────────────

export interface LaundryCheckoutResult {
  order_id: string;
  snap_token: string;
  redirect_url: string;
  amount: number;
}

/** Tolak pembayaran yang melompati tagihan laundry lebih lama milik siswa yang sama. */
async function pastikanBerurutan(admin: Admin, ids: string[]): Promise<void> {
  const { data: dipilih, error } = await admin.from("laundry_orders").select("student_id").in("id", ids);
  if (error) throw new Error(error.message);
  const siswaIds = [...new Set((dipilih ?? []).map((o) => o.student_id as string))];
  if (siswaIds.length !== 1) return; // validasi lain dilakukan RPC
  const { data: terbuka, error: e2 } = await admin.from("laundry_orders")
    .select("id, laundry_date, created_at, status, midtrans_order_id")
    .eq("student_id", siswaIds[0]).in("status", [...PAYABLE_STATUSES]);
  if (e2) throw new Error(e2.message);
  const urut = urutkanTagihanLaundry(((terbuka ?? []) as Array<{ id: string; laundry_date: string; created_at: string | null; status: string; midtrans_order_id: string | null }>).filter(isPayable));
  const lompat = pilihanMelompat(urut, ids);
  if (lompat) throw new Error(pesanTagihanBerurutan(lompat.laundry_date));
}

export const laundryCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { orderIds: string[] }) => d)
  .handler(async ({ data, context }): Promise<LaundryCheckoutResult> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    await requireRole(admin, userId, ["ortu"]);
    const ids = [...new Set((data?.orderIds ?? []).map(String))];
    if (ids.length === 0) throw new Error("Pilih minimal satu tagihan laundry");
    const serverKey = readEnv("MIDTRANS_SERVER_KEY");
    if (!serverKey) throw new Error("Pembayaran online belum dikonfigurasi");

    await pastikanBerurutan(admin, ids);

    const orderId = laundryOrderId();
    const { data: opened, error } = await admin.rpc("laundry_open_midtrans_session", {
      p_user_id: userId, p_order_ids: ids, p_order_id: orderId,
    });
    if (error) throw new Error(error.message);
    const amount = Number((opened as { amount: number }).amount);
    const studentId = String((opened as { student_id: string }).student_id);

    const { getRequest } = await import("@tanstack/react-start/server");
    const origin = new URL(getRequest().url).origin;
    const { data: siswa } = await admin.from("siswa").select("nama").eq("id", studentId).maybeSingle();
    const { data: profile } = await admin.from("users_profile").select("email").eq("id", userId).maybeSingle();
    const baseUrl = serverKey.startsWith("SB-") ? "https://app.sandbox.midtrans.com" : "https://app.midtrans.com";
    const payload = {
      transaction_details: { order_id: orderId, gross_amount: amount },
      customer_details: { first_name: `Ortu ${siswa?.nama ?? ""}`.trim().slice(0, 50), ...(profile?.email ? { email: profile.email } : {}) },
      item_details: [{ id: "laundry", price: amount, quantity: 1, name: `Laundry ${siswa?.nama ?? ""}`.slice(0, 50) }],
      callbacks: {
        finish: `${origin}/portal/layanan/laundry?tab=riwayat&order=${orderId}`,
        unfinish: `${origin}/portal/layanan/laundry`,
        error: `${origin}/portal/layanan/laundry`,
      },
      expiry: { unit: "hours", duration: 24 },
      enabled_payments: ["other_qris", "gopay", "shopeepay"],
      qris: { acquirer: "gopay" },
    };
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/snap/v1/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Basic ${btoa(`${serverKey}:`)}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      // Sesi tetap terkunci sampai notifikasi/kedaluwarsa; jangan dibuka ganda.
      throw new Error("Midtrans tidak menjawab. Coba lagi beberapa menit lagi.");
    }
    const body = await res.json() as { token?: string; redirect_url?: string; error_messages?: string[] };
    if (!res.ok || !body.token) {
      if ([400, 401, 403, 422].includes(res.status)) {
        await admin.rpc("laundry_release_midtrans_session", { p_order_id: orderId, p_status: "failed" });
      }
      throw new Error(body.error_messages?.[0] || "Gagal membuat pembayaran online");
    }
    const redirect = body.redirect_url || `${baseUrl}/snap/v2/vtweb/${body.token}`;
    await admin.from("laundry_midtrans_sessions").update({ snap_token: body.token, redirect_url: redirect, updated_at: new Date().toISOString() })
      .eq("order_id", orderId);
    return { order_id: orderId, snap_token: body.token, redirect_url: redirect, amount };
  });

/** Akun berperan laundry_mitra (utama atau tambahan), untuk dihubungkan ke data mitra. */
export const laundryMitraUsers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Array<{ id: string; email: string | null }>> => {
    const admin = createAdminClient();
    await requireRole(admin, requireContext(context).userId, LAUNDRY_MANAGERS);
    const { data, error } = await admin.from("users_profile").select("id, email")
      .or("role.eq.laundry_mitra,peran_tambahan.cs.{laundry_mitra}").order("email");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

// ─── Pembayaran online tertunda (portal orang tua) ───────────────────────────

export interface LaundryPendingOnline {
  order_id: string;
  amount: number;
  order_count: number;
  created_at: string;
  /** false bila halaman Midtrans sudah lewat 24 jam; hanya bisa dibatalkan. */
  can_resume: boolean;
}

const BATAS_SESI_MS = 24 * 3600 * 1000;

async function sesiOrtu(admin: Admin, userId: string, orderId: string) {
  const { data: sesi, error } = await admin.from("laundry_midtrans_sessions")
    .select("order_id, user_id, student_id, status, amount, snap_token, redirect_url, created_at")
    .eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!sesi) throw new Error("Pembayaran online tidak ditemukan");
  if (sesi.user_id !== userId) {
    const { data: ortu } = await admin.rpc("is_ortu_of", { p_user_id: userId, p_siswa_id: sesi.student_id });
    if (!ortu) throw new Error("Akses ditolak");
  }
  return sesi;
}

/** Pembayaran online Laundry yang masih menunggu, untuk satu anak. */
export const laundryPendingOnline = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { studentId: string }) => d)
  .handler(async ({ data, context }): Promise<LaundryPendingOnline[]> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    await requireRole(admin, userId, ["ortu"]);
    const { data: ortu } = await admin.rpc("is_ortu_of", { p_user_id: userId, p_siswa_id: data.studentId });
    if (!ortu) throw new Error("Akses ditolak");
    const { data: rows, error } = await admin.from("laundry_midtrans_sessions")
      .select("order_id, amount, laundry_order_ids, created_at, redirect_url")
      .eq("student_id", data.studentId).eq("status", "pending").order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({
      order_id: r.order_id,
      amount: r.amount,
      order_count: r.laundry_order_ids?.length ?? 0,
      created_at: r.created_at,
      can_resume: !!r.redirect_url && Date.now() - Date.parse(r.created_at) < BATAS_SESI_MS,
    }));
  });

/** Buka lagi halaman Midtrans yang sama untuk pembayaran tertunda. */
export const laundryResumeCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { orderId: string }) => d)
  .handler(async ({ data, context }): Promise<{ redirect_url: string }> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    await requireRole(admin, userId, ["ortu"]);
    const sesi = await sesiOrtu(admin, userId, data.orderId);
    if (sesi.status !== "pending") throw new Error("Pembayaran ini sudah tidak menunggu. Muat ulang halaman.");
    if (!sesi.redirect_url || Date.now() - Date.parse(sesi.created_at) >= BATAS_SESI_MS) {
      throw new Error("Batas waktu pembayaran ini sudah habis. Batalkan, lalu bayar ulang.");
    }
    const key = readEnv("MIDTRANS_SERVER_KEY");
    if (key) {
      const st = await readGatewayStatus(sesi.order_id, key).catch(() => null);
      if (isGatewayPaid(st)) {
        await processLaundryNotification(admin, st as unknown as LaundryNotification);
        throw new Error("Pembayaran ini sudah berhasil. Muat ulang halaman.");
      }
    }
    return { redirect_url: sesi.redirect_url };
  });

/**
 * Batalkan pembayaran online tertunda: tutup halaman dan kode bayar di Midtrans,
 * lalu lepaskan cucian supaya bisa dipilih lagi. Bila ternyata sudah dibayar,
 * pembayaran dicatat dan pembatalan ditolak.
 */
export const laundryCancelCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator((d: { orderId: string }) => d)
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const admin = createAdminClient();
    const userId = requireContext(context).userId;
    await requireRole(admin, userId, ["ortu"]);
    const sesi = await sesiOrtu(admin, userId, data.orderId);
    if (sesi.status !== "pending") return { ok: true };
    const key = readEnv("MIDTRANS_SERVER_KEY");
    if (!key) throw new Error("Pembayaran online belum dikonfigurasi");
    const catatLunas = async (payload: unknown) => {
      await processLaundryNotification(admin, payload as LaundryNotification);
    };
    if (Date.now() - Date.parse(sesi.created_at) > BATAS_SESI_MS + 10 * 60 * 1000) {
      // Pembayaran dibuat dengan batas 24 jam, jadi sudah tidak bisa dibayar lagi;
      // token Midtrans yang kedaluwarsa juga tidak bisa dibatalkan. Cukup pastikan belum lunas.
      const st = await readGatewayStatus(sesi.order_id, key);
      if (isGatewayPaid(st)) {
        await catatLunas(st);
        throw new Error("Pembayaran ini sudah berhasil. Muat ulang halaman.");
      }
    } else {
      await closeGatewaySession({ order_id: sesi.order_id, snap_token: sesi.snap_token, created_at: sesi.created_at }, key, catatLunas);
    }
    const { error } = await admin.rpc("laundry_release_midtrans_session", { p_order_id: sesi.order_id, p_status: "cancelled" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
