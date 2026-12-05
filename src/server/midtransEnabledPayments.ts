// Daftar channel Midtrans Snap (`enabled_payments`) untuk pembayaran tagihan
// dan SPMB. Snap hanya menampilkan channel yang ada di daftar ini DAN aktif di
// dashboard Midtrans, jadi channel yang belum aktif aman dicantumkan.
// Kode channel: Bank Mandiri = "echannel" (Mandiri Bill Payment), CIMB Niaga =
// "cimb_va", QRIS generik = "other_qris" (bukan "qris").
export const DEFAULT_ENABLED_PAYMENTS: readonly string[] = [
  "credit_card",
  "bca_va", "bni_va", "bri_va", "echannel", "cimb_va", "permata_va", "other_va",
  "gopay", "shopeepay", "other_qris",
  "indomaret", "alfamart",
];

/** MIDTRANS_ENABLED_PAYMENTS (dipisah koma) membatasi channel; kosong = daftar bawaan. */
export function parseEnabledPayments(raw: string | undefined | null): string[] {
  const list = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length > 0 ? list : [...DEFAULT_ENABLED_PAYMENTS];
}

