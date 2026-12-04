// Rekap kasir Laundry: baris penerimaan (pembayaran tagihan dan setoran Wadiah)
// dan ringkasannya per cara bayar dan per petugas.

export type JenisRekapLaundry = "pembayaran" | "setoran" | "batal_setoran";

export interface RekapKasirLaundryRow {
  /** id pembayaran (jenis pembayaran) atau id transaksi Wadiah (setoran/batal). */
  id: string;
  jenis: JenisRekapLaundry;
  waktu: string;
  nomor: string;
  siswa_nama: string;
  siswa_kelas: string | null;
  method: string;
  /** Uang masuk (negatif untuk pembatalan setoran). Bagian yang dibayar Wadiah tidak termasuk. */
  diterima: number;
  /** Bagian tagihan yang dibayar dari saldo Wadiah (bukan uang masuk). */
  wadiah_dipakai: number;
  petugas_id: string | null;
  petugas_nama: string;
}

export const PETUGAS_ONLINE = "Online (QRIS)";
export const PETUGAS_PORTAL = "Portal orang tua";

/** Nama petugas sebuah pembayaran tagihan: hanya pembayaran di kasir yang memakai nama akun. */
export function namaPetugasPembayaran(channel: string, nama: string | null | undefined): string {
  if (channel === "kasir") return nama || "Petugas";
  if (channel === "midtrans") return PETUGAS_ONLINE;
  if (channel === "portal_wadiah") return PETUGAS_PORTAL;
  return "Tanpa petugas";
}

export const JENIS_REKAP_LAUNDRY_LABEL: Record<JenisRekapLaundry, string> = {
  pembayaran: "Pembayaran laundry",
  setoran: "Setoran Wadiah",
  batal_setoran: "Batal setoran Wadiah",
};

export interface RingkasanRekapKasirLaundry {
  total_diterima: number;
  jumlah_transaksi: number;
  pembayaran: number;
  setoran_wadiah: number;
  wadiah_dipakai: number;
  per_cara: Array<{ method: string; count: number; total: number }>;
  per_petugas: Array<{ nama: string; count: number; total: number }>;
}

export function ringkasRekapKasirLaundry(rows: readonly RekapKasirLaundryRow[]): RingkasanRekapKasirLaundry {
  const perCara = new Map<string, { method: string; count: number; total: number }>();
  const perPetugas = new Map<string, { nama: string; count: number; total: number }>();
  const out: RingkasanRekapKasirLaundry = {
    total_diterima: 0, jumlah_transaksi: rows.length, pembayaran: 0, setoran_wadiah: 0, wadiah_dipakai: 0,
    per_cara: [], per_petugas: [],
  };
  for (const r of rows) {
    out.total_diterima += r.diterima;
    out.wadiah_dipakai += r.wadiah_dipakai;
    if (r.jenis === "pembayaran") out.pembayaran += r.diterima;
    else out.setoran_wadiah += r.diterima;
    if (r.diterima !== 0) {
      const c = perCara.get(r.method) ?? { method: r.method, count: 0, total: 0 };
      c.count += 1; c.total += r.diterima; perCara.set(r.method, c);
    }
    const p = perPetugas.get(r.petugas_nama) ?? { nama: r.petugas_nama, count: 0, total: 0 };
    p.count += 1; p.total += r.diterima; perPetugas.set(r.petugas_nama, p);
  }
  out.per_cara = [...perCara.values()].sort((a, b) => b.total - a.total);
  out.per_petugas = [...perPetugas.values()].sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  return out;
}
