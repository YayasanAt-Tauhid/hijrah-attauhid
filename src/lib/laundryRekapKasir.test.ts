import { describe, expect, it } from "vitest";
import { namaPetugasPembayaran, ringkasRekapKasirLaundry, type RekapKasirLaundryRow } from "./laundryRekapKasir";

const row = (o: Partial<RekapKasirLaundryRow>): RekapKasirLaundryRow => ({
  id: "x", jenis: "pembayaran", waktu: "2026-12-05T01:00:00Z", nomor: "L-1", siswa_nama: "A", siswa_kelas: null,
  method: "tunai", diterima: 0, wadiah_dipakai: 0, petugas_id: "u1", petugas_nama: "Fitri", ...o,
});

describe("ringkasRekapKasirLaundry", () => {
  it("menjumlah uang masuk per cara bayar dan per petugas; Wadiah dipakai terpisah", () => {
    const r = ringkasRekapKasirLaundry([
      row({ id: "1", diterima: 20000, wadiah_dipakai: 5000 }),
      row({ id: "2", jenis: "setoran", method: "transfer", diterima: 100000 }),
      row({ id: "3", jenis: "batal_setoran", method: "transfer", diterima: -100000, petugas_nama: "Bagus" }),
      row({ id: "4", method: "wadiah", diterima: 0, wadiah_dipakai: 15000 }),
      row({ id: "5", method: "qris", diterima: 12000, petugas_id: null, petugas_nama: "Online (QRIS)" }),
    ]);
    expect(r.total_diterima).toBe(32000);
    expect(r.pembayaran).toBe(32000);
    expect(r.setoran_wadiah).toBe(0);
    expect(r.wadiah_dipakai).toBe(20000);
    expect(r.jumlah_transaksi).toBe(5);
    expect(r.per_cara).toEqual([
      { method: "tunai", count: 1, total: 20000 },
      { method: "qris", count: 1, total: 12000 },
      { method: "transfer", count: 2, total: 0 },
    ]);
    expect(r.per_petugas.map((p) => [p.nama, p.count, p.total])).toEqual([
      ["Bagus", 1, -100000], ["Fitri", 3, 120000], ["Online (QRIS)", 1, 12000],
    ]);
  });
});

describe("namaPetugasPembayaran", () => {
  it("memakai nama petugas untuk pembayaran di kasir", () => {
    expect(namaPetugasPembayaran("kasir", "Fitri")).toBe("Fitri");
    expect(namaPetugasPembayaran("kasir", null)).toBe("Petugas");
  });
  it("pembayaran online dan portal tidak memakai nama akun", () => {
    expect(namaPetugasPembayaran("midtrans", "Ortu A")).toBe("Online (QRIS)");
    expect(namaPetugasPembayaran("portal_wadiah", "Ortu A")).toBe("Portal orang tua");
    expect(namaPetugasPembayaran("lain", null)).toBe("Tanpa petugas");
  });
});
