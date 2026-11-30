import { describe, expect, it } from "vitest";
import { bersihkanKeterangan, labelMetode, labelTagihanOrtu, metodeDariKeterangan } from "./portalRiwayatLabel";

describe("labelMetode", () => {
  it("menerjemahkan jenis pembayaran Midtrans yang umum", () => {
    expect(labelMetode("qris")).toBe("QRIS");
    expect(labelMetode("bank_transfer")).toBe("Transfer bank");
    expect(labelMetode("gopay")).toBe("GoPay");
    expect(labelMetode("credit_card")).toBe("Kartu kredit");
  });

  it("mengubah nilai lain menjadi teks yang rapi tanpa menebak artinya", () => {
    expect(labelMetode("cstore")).toBe("Minimarket");
    expect(labelMetode("some_new_method")).toBe("Some new method");
  });

  it("kosong bila tidak ada", () => {
    expect(labelMetode(null)).toBe("");
    expect(labelMetode(undefined)).toBe("");
    expect(labelMetode("  ")).toBe("");
  });
});

describe("labelTagihanOrtu", () => {
  it("menyusun nama tagihan, periode, dan nama siswa tanpa istilah pembukuan", () => {
    expect(labelTagihanOrtu({ jenis: "SPP SD-B11", periode: "November 2026", namaSiswa: "Shiraz Almira Sitohang" }))
      .toBe("SPP SD-B11 · November 2026 · Shiraz Almira Sitohang");
  });

  it("memakai label_tampil bila ada dan tidak mengulang periode yang sudah termuat", () => {
    expect(labelTagihanOrtu({ label: "Saldo SPP Juli 2026", jenis: "SPP SD", periode: "Juli 2026", namaSiswa: "Ahmad" }))
      .toBe("Saldo SPP Juli 2026 · Ahmad");
  });

  it("memakai nama bulan bila periode kosong", () => {
    expect(labelTagihanOrtu({ jenis: "SPP SD", bulan: 11, namaSiswa: "Ahmad" })).toBe("SPP SD · November · Ahmad");
  });

  it("membersihkan teks jurnal bila hanya keterangan yang tersedia", () => {
    const hasil = labelTagihanOrtu({
      jenis: "Pembayaran Piutang SPP SD-B11 - Shiraz Almira Sitohang [Online - HAT-20261127-5753C94F169A4419 via qris]",
    });
    expect(hasil).toBe("SPP SD-B11 - Shiraz Almira Sitohang");
    for (const terlarang of ["Piutang", "[Online", "HAT-", "qris", "Pembayaran "]) {
      expect(hasil).not.toContain(terlarang);
    }
  });

  it("tidak memuat nomor jurnal atau Diterima di Muka", () => {
    expect(bersihkanKeterangan("Pembayaran Diterima di Muka SPP TK Desember 2026 | JU-2026-6309")).toBe("SPP TK Desember 2026");
  });

  it("cadangan 'Pembayaran' bila semua kosong", () => {
    expect(labelTagihanOrtu({})).toBe("Pembayaran");
  });
});

describe("metodeDariKeterangan", () => {
  it("mengenali pembayaran online lama dari keterangan jurnal", () => {
    expect(metodeDariKeterangan("Pembayaran Piutang SPP [Online - HAT-20261127-5753C94F169A4419 via qris]"))
      .toEqual({ paymentType: "qris", orderId: "HAT-20261127-5753C94F169A4419" });
  });

  it("null untuk pembayaran tunai", () => {
    expect(metodeDariKeterangan("Pembayaran SPP SD November 2026")).toBeNull();
    expect(metodeDariKeterangan(null)).toBeNull();
  });
});
