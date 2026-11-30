// Nama metode pembayaran yang ramah dibaca orang tua (tampilan saja).
const METODE: Record<string, string> = {
  qris: "QRIS",
  bank_transfer: "Transfer bank",
  echannel: "Mandiri Bill",
  gopay: "GoPay",
  shopeepay: "ShopeePay",
  credit_card: "Kartu kredit",
  cstore: "Minimarket",
};

export function labelMetode(paymentType: string | null | undefined): string {
  const nilai = (paymentType ?? "").trim().toLowerCase();
  if (!nilai) return "";
  if (METODE[nilai]) return METODE[nilai];
  const teks = nilai.replace(/_/g, " ");
  return teks.charAt(0).toUpperCase() + teks.slice(1);
}

const NAMA_BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

// Pola keterangan jurnal pembayaran online: "... [Online - <order_id> via <payment_type>]".
const POLA_ONLINE = /\[Online - (\S+) via ([^\]\s]+)\]/i;

/**
 * Buang istilah pembukuan dari teks keterangan jurnal agar layak dibaca orang
 * tua: awalan "Pembayaran (Piutang|Diterima di Muka)", penanda "[Online - ...]",
 * dan potongan tambahan setelah " | " (catatan kasir, nomor jurnal, dispensasi).
 */
export function bersihkanKeterangan(teks: string | null | undefined): string {
  let hasil = (teks ?? "").split(" | ")[0];
  hasil = hasil.replace(/\[Online - [^\]]*\]/gi, "");
  hasil = hasil.replace(/^\s*Pembayaran\s+(Piutang\s+|Diterima di Muka\s+)?/i, "");
  return hasil.replace(/\s+/g, " ").trim();
}

export interface LabelTagihanInput {
  label?: string | null; // tagihan.label_tampil
  jenis?: string | null; // nama jenis pembayaran
  periode?: string | null; // mis. "November 2026"
  bulan?: number | null;
  namaSiswa?: string | null;
}

/** Nama tagihan untuk orang tua: "SPP SD · November 2026 · Nama Siswa". */
export function labelTagihanOrtu(input: LabelTagihanInput): string {
  const dasar = bersihkanKeterangan(input.label) || bersihkanKeterangan(input.jenis);
  const periode = (input.periode ?? "").trim() ||
    (input.bulan && input.bulan >= 1 && input.bulan <= 12 ? NAMA_BULAN[input.bulan - 1] : "");
  const bagian: string[] = [];
  if (dasar) bagian.push(dasar);
  if (periode && !dasar.toLowerCase().includes(periode.toLowerCase())) bagian.push(periode);
  const nama = (input.namaSiswa ?? "").trim();
  if (nama && !dasar.toLowerCase().includes(nama.toLowerCase())) bagian.push(nama);
  return bagian.join(" · ") || "Pembayaran";
}

/** Kenali pembayaran online lama (tanpa kuitansi) dari keterangan jurnalnya. */
export function metodeDariKeterangan(
  teks: string | null | undefined,
): { paymentType: string; orderId: string } | null {
  const cocok = POLA_ONLINE.exec(teks ?? "");
  return cocok ? { orderId: cocok[1], paymentType: cocok[2] } : null;
}
