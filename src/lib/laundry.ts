// Aturan murni modul Laundry (peran, status, hitungan). Basis data tetap sumber
// kebenaran: harga, bagi hasil, dan pelunasan dihitung ulang di fungsi SQL.

export const LAUNDRY_ROLES = ["laundry_petugas", "laundry_kasir", "laundry_mitra"] as const;
export type LaundryRole = (typeof LAUNDRY_ROLES)[number];

export const LAUNDRY_MANAGER_ROLES = ["admin", "bendahara", "keuangan"] as const;

type Peran = string | null | undefined;

export function isLaundryOnlyRole(role: Peran): role is LaundryRole {
  return !!role && (LAUNDRY_ROLES as readonly string[]).includes(role);
}

/** Peran tambahan yang boleh dipasang pada akun (unit usaha). Urutan = prioritas. */
export const EXTRA_ROLE_OPTIONS = [
  { value: "laundry_kasir", label: "Kasir Laundry" },
  { value: "laundry_petugas", label: "Petugas Laundry" },
  { value: "laundry_mitra", label: "Mitra Laundry" },
] as const;

/**
 * Peran yang berlaku di modul Laundry: peran utama bila pengelola atau peran laundry,
 * selain itu peran tambahan laundry dengan prioritas tertinggi. Sama dengan
 * public.laundry_current_role() di basis data.
 */
export function effectiveLaundryRole(role: Peran, extraRoles: readonly string[] | null | undefined): string | null {
  if (isLaundryManager(role) || isLaundryOnlyRole(role)) return role as string;
  const extras = extraRoles ?? [];
  return EXTRA_ROLE_OPTIONS.map((o) => o.value as string).find((r) => extras.includes(r)) ?? null;
}

export function isLaundryManager(role: Peran): boolean {
  return !!role && (LAUNDRY_MANAGER_ROLES as readonly string[]).includes(role);
}

/** Petugas, kasir, dan pengelola boleh membuat order. */
export function canCreateLaundryOrder(role: Peran): boolean {
  return isLaundryManager(role) || role === "laundry_petugas" || role === "laundry_kasir";
}

export function canUseLaundryCashier(role: Peran): boolean {
  return isLaundryManager(role) || role === "laundry_kasir";
}

export function canReviewLaundryOrder(role: Peran): boolean {
  return isLaundryManager(role) || role === "laundry_mitra";
}

/** Halaman /laundry yang boleh dibuka tiap peran (alamat persis atau awalan). */
const PATH_ROLES: ReadonlyArray<readonly [string, (role: Peran) => boolean]> = [
  ["/laundry/order-baru", canCreateLaundryOrder],
  ["/laundry/kasir", canUseLaundryCashier],
  ["/laundry/wadiah", canUseLaundryCashier],
  ["/laundry/rekap-kasir", canUseLaundryCashier],
  ["/laundry/setoran-mitra", isLaundryManager],
  ["/laundry/laporan", isLaundryManager],
  ["/laundry/pengaturan", isLaundryManager],
  ["/laundry", (role) => isLaundryManager(role) || isLaundryOnlyRole(role)],
];

export function canOpenLaundryPath(role: Peran, pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  for (const [prefix, allow] of PATH_ROLES) {
    if (path === prefix || path.startsWith(prefix + "/")) return allow(role);
  }
  return false;
}

/**
 * Tujuan pengalihan penjaga rute /laundry, atau null bila boleh tampil.
 * Lokasi yang dibaca penjaga adalah lokasi global: saat pengguna pindah keluar
 * dari /laundry, penjaga masih sempat dirender dengan path tujuan. Path di luar
 * /laundry bukan urusan penjaga ini, jadi tidak boleh dialihkan balik.
 */
export function laundryGuardRedirect(role: Peran, pathname: string): "/laundry" | "/unauthorized" | null {
  if (!laundryRoleBolehBuka(pathname) || canOpenLaundryPath(role, pathname)) return null;
  return canOpenLaundryPath(role, "/laundry") ? "/laundry" : "/unauthorized";
}

/** Peran khusus laundry dikurung di /laundry. */
export function laundryRoleBolehBuka(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/laundry" || path.startsWith("/laundry/");
}

export const LAUNDRY_STATUS = {
  DRAFT: { label: "Draf", tone: "muted" },
  MENUNGGU_APPROVAL_MITRA: { label: "Menunggu mitra", tone: "warning" },
  DITOLAK_MITRA: { label: "Ditolak mitra", tone: "danger" },
  DISETUJUI_MITRA: { label: "Belum dibayar", tone: "info" },
  MENUNGGU_PEMBAYARAN: { label: "Menunggu pembayaran online", tone: "info" },
  DIBATALKAN: { label: "Dibatalkan", tone: "muted" },
  DIBAYAR: { label: "Lunas", tone: "success" },
  SELESAI: { label: "Lunas", tone: "success" },
} as const;
export type LaundryStatus = keyof typeof LAUNDRY_STATUS;

export function laundryStatusLabel(status: string): string {
  return (LAUNDRY_STATUS as Record<string, { label: string }>)[status]?.label ?? status;
}

export const PAYABLE_STATUSES: readonly string[] = ["DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN"];
export const PAID_STATUSES: readonly string[] = ["DIBAYAR", "SELESAI"];

export function isPayable(order: { status: string; midtrans_order_id?: string | null }): boolean {
  return PAYABLE_STATUSES.includes(order.status) && !order.midtrans_order_id;
}

export interface TagihanLaundryRingkas {
  status: string;
  total_price: number;
  wadiah_used: number;
  midtrans_order_id?: string | null;
}

/** Ringkasan tagihan laundry untuk portal: jumlah & sisa yang bisa dibayar, plus yang sedang menunggu bayar online. */
export function ringkasTagihanLaundry(orders: TagihanLaundryRingkas[]): { count: number; total: number; pendingOnline: number } {
  let count = 0;
  let total = 0;
  let pendingOnline = 0;
  for (const o of orders) {
    if (isPayable(o)) {
      count += 1;
      total += Math.max(0, o.total_price - (o.wadiah_used ?? 0));
    } else if (o.status === "MENUNGGU_PEMBAYARAN" && o.midtrans_order_id) {
      pendingOnline += 1;
    }
  }
  return { count, total, pendingOnline };
}

export const LAUNDRY_METHOD_LABEL: Record<string, string> = {
  tunai: "Tunai",
  cash: "Tunai",
  transfer: "Transfer",
  bank_transfer: "Transfer",
  wadiah: "Saldo Wadiah",
  qris: "QRIS / online",
  MIGRASI: "Migrasi",
};

export function laundryMethodLabel(method: string | null | undefined): string {
  if (!method) return "-";
  return LAUNDRY_METHOD_LABEL[method] ?? method;
}

export interface LaundryPriceLike {
  category: string;
  price_per_unit: number;
  unit_name: string;
}

export interface LaundryShareSettings {
  kiloan_yayasan_per_kg: number;
  non_kiloan_yayasan_percent: number;
}

/** Perkiraan harga di layar (sama dengan pemicu laundry_orders_before_write). */
export function estimateOrder(
  price: LaundryPriceLike,
  quantity: number,
  settings: LaundryShareSettings,
): { total: number; yayasan: number; vendor: number } | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const total = Math.round(price.price_per_unit * quantity);
  const yayasan = price.unit_name === "kg"
    ? Math.round(settings.kiloan_yayasan_per_kg * quantity)
    : Math.round((total * settings.non_kiloan_yayasan_percent) / 100);
  return { total, yayasan, vendor: total - yayasan };
}

export interface CashierInput {
  totalBill: number;
  wadiahBalance: number;
  wadiahUse: number;
  roundDown: boolean;
  roundingMultiple: number;
  method: "tunai" | "transfer";
  cashReceived: number;
  changeToWadiah: boolean;
}

export interface CashierBreakdown {
  wadiahUse: number;
  discount: number;
  amountDue: number;
  change: number;
  changeToWadiah: number;
  error: string | null;
}

/** Rincian pembayaran kasir (cermin laundry_settle_orders untuk pratinjau). */
export function cashierBreakdown(input: CashierInput): CashierBreakdown {
  const wadiahUse = Math.max(0, Math.min(Math.floor(input.wadiahUse || 0), input.wadiahBalance, input.totalBill));
  let amountDue = input.totalBill - wadiahUse;
  let discount = 0;
  if (input.roundDown && input.method === "tunai" && input.roundingMultiple > 0) {
    const rounded = Math.floor(amountDue / input.roundingMultiple) * input.roundingMultiple;
    discount = amountDue - rounded;
    amountDue = rounded;
  }
  const cash = Math.max(0, Math.floor(input.cashReceived || 0));
  const change = Math.max(0, cash - amountDue);
  const error = cash < amountDue ? "Uang diterima kurang dari yang harus dibayar." : null;
  return {
    wadiahUse,
    discount,
    amountDue,
    change,
    changeToWadiah: input.changeToWadiah ? change : 0,
    error,
  };
}

export function formatRupiah(n: number | null | undefined): string {
  return "Rp" + Math.round(n ?? 0).toLocaleString("id-ID");
}

export function formatQuantity(o: { weight_kg?: number | null; item_count?: number | null }): string {
  if (o.weight_kg != null) return `${Number(o.weight_kg).toLocaleString("id-ID")} kg`;
  if (o.item_count != null) return `${o.item_count} pcs`;
  return "-";
}

/** Pesan galat Postgres/PostgREST ke kalimat untuk pengguna. */
export function laundryErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as { message: unknown }).message ?? "");
    if (msg) return msg;
  }
  return "Terjadi kesalahan. Silakan coba lagi.";
}
