// Isi kwitansi Laundry (format kwitansi keuangan 241x140mm, PrintKuitansiGabungan).
import { formatQuantity } from "@/lib/laundry";

export interface KwitansiLaundryItem {
  id?: string;
  jenisNama: string;
  periodeLabel: string;
  bulan: number;
  jumlah: number;
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const rp = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;

function tanggalPendek(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return `${d} ${BULAN[Number(m) - 1]} ${y}`;
}

/** Tanggal kalender WIB (UTC+7) dari timestamp. */
function tanggalWib(ts: string): string {
  return new Date(new Date(ts).getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function kwitansiPembayaranLaundry(input: {
  payment: {
    total_bill: number; wadiah_used: number; rounding_discount: number; amount_due: number;
    cash_received: number; change_amount: number; change_to_wadiah: number; channel: string;
  };
  orders: Array<{ id: string; laundry_date: string; category: string; weight_kg?: number | null; item_count?: number | null; total_price: number }>;
  categoryLabel: (category: string) => string;
}): { items: KwitansiLaundryItem[]; keterangan?: string } {
  const { payment: p } = input;
  const items: KwitansiLaundryItem[] = input.orders.map((o) => ({
    id: o.id,
    jenisNama: `Laundry ${input.categoryLabel(o.category)} ${formatQuantity(o)}`,
    periodeLabel: tanggalPendek(o.laundry_date),
    bulan: 0,
    jumlah: o.total_price,
  }));
  if (p.wadiah_used > 0) items.push({ id: "wadiah", jenisNama: "Dibayar dari Saldo Wadiah", periodeLabel: "", bulan: 0, jumlah: -p.wadiah_used });
  if (p.rounding_discount > 0) items.push({ id: "pembulatan", jenisNama: "Pembulatan (sedekah)", periodeLabel: "", bulan: 0, jumlah: -p.rounding_discount });

  let keterangan: string | undefined;
  if (p.channel === "kasir" && p.cash_received > 0) {
    keterangan = `Uang diterima ${rp(p.cash_received)}`;
    if (p.change_amount > 0) {
      keterangan += ` · Kembalian ${rp(p.change_amount)}`;
      if (p.change_to_wadiah > 0) keterangan += ` (${rp(p.change_to_wadiah)} disimpan ke Saldo Wadiah)`;
    }
  }
  return { items, keterangan };
}

export function nomorKwitansiSetoran(tx: { id: string; created_at: string }): string {
  return `LDW-${tanggalWib(tx.created_at).replace(/-/g, "")}-${tx.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

export function kwitansiSetoranWadiah(tx: { amount: number; notes?: string | null }): { items: KwitansiLaundryItem[]; keterangan?: string } {
  return {
    items: [{ id: "setoran", jenisNama: "Setoran Saldo Wadiah Laundry", periodeLabel: "", bulan: 0, jumlah: tx.amount }],
    keterangan: tx.notes?.trim() || undefined,
  };
}
