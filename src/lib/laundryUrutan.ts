// Tagihan laundry dibayar berurutan dari yang terlama, seperti biaya SPP:
// tagihan lebih baru tidak bisa dipilih sebelum semua tagihan yang lebih lama dipilih.

export interface TagihanBerurutan {
  id: string;
  laundry_date: string;
  created_at?: string | null;
}

export function urutkanTagihanLaundry<T extends TagihanBerurutan>(orders: T[]): T[] {
  return [...orders].sort((a, b) =>
    a.laundry_date.localeCompare(b.laundry_date)
    || (a.created_at ?? "").localeCompare(b.created_at ?? "")
    || a.id.localeCompare(b.id));
}

/** Tagihan terlama sebelum `id` yang belum dipilih (penghalang), atau null bila `id` boleh dipilih. */
export function tagihanSebelumnyaBelumDipilih<T extends TagihanBerurutan>(urut: T[], pilih: Set<string>, id: string): T | null {
  for (const o of urut) {
    if (o.id === id) return null;
    if (!pilih.has(o.id)) return o;
  }
  return null;
}

/** Melepas `id` beserta semua tagihan sesudahnya agar pilihan tidak melompat. */
export function lepasBerurutan<T extends TagihanBerurutan>(urut: T[], pilih: Set<string>, id: string): Set<string> {
  const idx = urut.findIndex((o) => o.id === id);
  const next = new Set(pilih);
  if (idx < 0) { next.delete(id); return next; }
  for (const o of urut.slice(idx)) next.delete(o.id);
  return next;
}

/** Tagihan pertama yang dilewati oleh pilihan `ids` (bukan awal urutan), atau null bila pilihan berurutan. */
export function pilihanMelompat<T extends TagihanBerurutan>(urut: T[], ids: Iterable<string>): T | null {
  const pilih = new Set(ids);
  let n = 0;
  for (const o of urut) if (pilih.has(o.id)) n++;
  for (let i = 0; i < urut.length && n > 0; i++) {
    if (!pilih.has(urut[i].id)) return urut[i];
    n--;
  }
  return null;
}

export function pesanTagihanBerurutan(tanggalLaundry: string): string {
  const t = new Date(`${tanggalLaundry}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  return `Pilih dulu tagihan laundry yang lebih lama (${t}).`;
}
