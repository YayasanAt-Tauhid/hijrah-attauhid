import { describe, expect, it } from "vitest";
import { kwitansiPembayaranLaundry, kwitansiSetoranWadiah, nomorKwitansiSetoran } from "./laundryKwitansi";

const label = (c: string) => (c === "kiloan" ? "Kiloan" : c);

describe("kwitansiPembayaranLaundry", () => {
  it("rincian order, potongan Wadiah dan pembulatan, jumlah = uang dibayar", () => {
    const k = kwitansiPembayaranLaundry({
      payment: { total_bill: 27000, wadiah_used: 5000, rounding_discount: 2000, amount_due: 20000,
        cash_received: 50000, change_amount: 30000, change_to_wadiah: 10000, channel: "kasir" },
      orders: [
        { id: "a", laundry_date: "2026-12-02", category: "kiloan", weight_kg: 3, item_count: null, total_price: 15000 },
        { id: "b", laundry_date: "2026-12-03", category: "selimut", weight_kg: null, item_count: 2, total_price: 12000 },
      ],
      categoryLabel: label,
    });
    expect(k.items.map((i) => [i.jenisNama, i.periodeLabel, i.jumlah])).toEqual([
      ["Laundry Kiloan 3 kg", "02 Des 2026", 15000],
      ["Laundry selimut 2 pcs", "03 Des 2026", 12000],
      ["Dibayar dari Saldo Wadiah", "", -5000],
      ["Pembulatan (sedekah)", "", -2000],
    ]);
    expect(k.items.reduce((s, i) => s + i.jumlah, 0)).toBe(20000);
    expect(k.keterangan).toBe("Uang diterima Rp 50.000 · Kembalian Rp 30.000 (Rp 10.000 disimpan ke Saldo Wadiah)");
  });

  it("pembayaran online tanpa keterangan uang tunai", () => {
    const k = kwitansiPembayaranLaundry({
      payment: { total_bill: 15000, wadiah_used: 0, rounding_discount: 0, amount_due: 15000,
        cash_received: 15000, change_amount: 0, change_to_wadiah: 0, channel: "midtrans" },
      orders: [{ id: "a", laundry_date: "2026-12-02", category: "kiloan", weight_kg: 3, item_count: null, total_price: 15000 }],
      categoryLabel: label,
    });
    expect(k.items).toHaveLength(1);
    expect(k.keterangan).toBeUndefined();
  });
});

describe("setoran Wadiah", () => {
  it("nomor kwitansi setoran stabil dari tanggal (WIB) dan id", () => {
    expect(nomorKwitansiSetoran({ id: "3f2a9c1e-0000-4000-8000-000000000000", created_at: "2026-12-04T18:30:00Z" }))
      .toBe("LDW-20261205-3F2A9C");
  });
  it("satu baris setoran", () => {
    const k = kwitansiSetoranWadiah({ amount: 100000, notes: "titip bulan Desember" });
    expect(k.items).toEqual([{ id: "setoran", jenisNama: "Setoran Saldo Wadiah Laundry", periodeLabel: "", bulan: 0, jumlah: 100000 }]);
    expect(k.keterangan).toBe("titip bulan Desember");
  });
});
