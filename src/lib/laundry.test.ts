import { describe, expect, it } from "vitest";
import {
  canOpenLaundryPath,
  laundryGuardRedirect,
  effectiveLaundryRole,
  cashierBreakdown,
  estimateOrder,
  isLaundryOnlyRole,
  isPayable,
  laundryRoleBolehBuka,
  laundryStatusLabel,
  ringkasTagihanLaundry,
} from "./laundry";

describe("peran laundry", () => {
  it("mengenali peran khusus laundry", () => {
    expect(isLaundryOnlyRole("laundry_mitra")).toBe(true);
    expect(isLaundryOnlyRole("kasir")).toBe(false);
  });

  it("membatasi halaman per peran", () => {
    expect(canOpenLaundryPath("laundry_petugas", "/laundry")).toBe(true);
    expect(canOpenLaundryPath("laundry_petugas", "/laundry/order-baru")).toBe(true);
    expect(canOpenLaundryPath("laundry_petugas", "/laundry/kasir")).toBe(false);
    expect(canOpenLaundryPath("laundry_kasir", "/laundry/kasir")).toBe(true);
    expect(canOpenLaundryPath("laundry_kasir", "/laundry/wadiah/")).toBe(true);
    expect(canOpenLaundryPath("laundry_mitra", "/laundry")).toBe(true);
    expect(canOpenLaundryPath("laundry_mitra", "/laundry/order-baru")).toBe(false);
    expect(canOpenLaundryPath("laundry_mitra", "/laundry/pengaturan")).toBe(false);
    expect(canOpenLaundryPath("bendahara", "/laundry/setoran-mitra")).toBe(true);
    expect(canOpenLaundryPath("kasir", "/laundry")).toBe(false);
    expect(canOpenLaundryPath("guru", "/laundry/laporan")).toBe(false);
  });

  it("mengurung peran laundry di /laundry", () => {
    expect(laundryRoleBolehBuka("/laundry/kasir")).toBe(true);
    expect(laundryRoleBolehBuka("/")).toBe(false);
    expect(laundryRoleBolehBuka("/laundryx")).toBe(false);
  });
});

describe("hitungan order", () => {
  const settings = { kiloan_yayasan_per_kg: 2000, non_kiloan_yayasan_percent: 20 };
  it("kiloan memakai bagian yayasan per kg", () => {
    expect(estimateOrder({ category: "kiloan", price_per_unit: 7000, unit_name: "kg" }, 2.5, settings))
      .toEqual({ total: 17500, yayasan: 5000, vendor: 12500 });
  });
  it("non kiloan memakai persen", () => {
    expect(estimateOrder({ category: "selimut", price_per_unit: 15000, unit_name: "pcs" }, 1, settings))
      .toEqual({ total: 15000, yayasan: 3000, vendor: 12000 });
  });
  it("jumlah nol tidak valid", () => {
    expect(estimateOrder({ category: "kiloan", price_per_unit: 7000, unit_name: "kg" }, 0, settings)).toBeNull();
  });
});

describe("kasir", () => {
  const base = {
    totalBill: 9100, wadiahBalance: 0, wadiahUse: 0, roundDown: false, roundingMultiple: 500,
    method: "tunai" as const, cashReceived: 10000, changeToWadiah: false,
  };
  it("tanpa pembulatan", () => {
    expect(cashierBreakdown(base)).toMatchObject({ amountDue: 9100, discount: 0, change: 900, error: null });
  });
  it("pembulatan ke bawah jadi potongan", () => {
    expect(cashierBreakdown({ ...base, roundDown: true })).toMatchObject({ amountDue: 9000, discount: 100, change: 1000 });
  });
  it("pembulatan hanya untuk tunai", () => {
    expect(cashierBreakdown({ ...base, roundDown: true, method: "transfer" })).toMatchObject({ amountDue: 9100, discount: 0 });
  });
  it("Wadiah dibatasi saldo dan tagihan, kembalian bisa ke Wadiah", () => {
    const r = cashierBreakdown({ ...base, totalBill: 32500, wadiahBalance: 10000, wadiahUse: 50000, cashReceived: 50000, changeToWadiah: true });
    expect(r).toMatchObject({ wadiahUse: 10000, amountDue: 22500, change: 27500, changeToWadiah: 27500 });
  });
  it("uang kurang memberi galat", () => {
    expect(cashierBreakdown({ ...base, cashReceived: 5000 }).error).not.toBeNull();
  });
});

describe("status", () => {
  it("label dan bisa dibayar", () => {
    expect(laundryStatusLabel("DISETUJUI_MITRA")).toBe("Belum dibayar");
    expect(isPayable({ status: "DISETUJUI_MITRA", midtrans_order_id: null })).toBe(true);
    expect(isPayable({ status: "DISETUJUI_MITRA", midtrans_order_id: "HAT-LDR-1" })).toBe(false);
    expect(isPayable({ status: "DIBAYAR" })).toBe(false);
  });
});

describe("ringkasan tagihan portal", () => {
  it("menjumlah sisa tagihan yang bisa dibayar saja", () => {
    const r = ringkasTagihanLaundry([
      { status: "DISETUJUI_MITRA", total_price: 12000, wadiah_used: 2000, midtrans_order_id: null },
      { status: "DISETUJUI_MITRA", total_price: 5000, wadiah_used: 0, midtrans_order_id: null },
      { status: "MENUNGGU_PEMBAYARAN", total_price: 7000, wadiah_used: 0, midtrans_order_id: "HAT-LDR-9" },
      { status: "MENUNGGU_APPROVAL_MITRA", total_price: 9000, wadiah_used: 0, midtrans_order_id: null },
      { status: "DIBAYAR", total_price: 4000, wadiah_used: 0, midtrans_order_id: null },
    ]);
    expect(r).toEqual({ count: 2, total: 15000, pendingOnline: 1 });
  });
  it("kosong", () => {
    expect(ringkasTagihanLaundry([])).toEqual({ count: 0, total: 0, pendingOnline: 0 });
  });
});

describe("laundryGuardRedirect", () => {
  it("tidak menahan navigasi keluar dari /laundry", () => {
    expect(laundryGuardRedirect("admin", "/")).toBeNull();
    expect(laundryGuardRedirect("keuangan", "/keuangan/pembayaran")).toBeNull();
    expect(laundryGuardRedirect("laundry_petugas", "/")).toBeNull();
  });
  it("mengarahkan halaman /laundry yang tidak boleh dibuka", () => {
    expect(laundryGuardRedirect("admin", "/laundry/kasir")).toBeNull();
    expect(laundryGuardRedirect("laundry_petugas", "/laundry/kasir")).toBe("/laundry");
    expect(laundryGuardRedirect("guru", "/laundry")).toBe("/unauthorized");
  });
});

describe("effectiveLaundryRole (peran tambahan)", () => {
  it("peran utama laundry atau pengelola tetap dipakai", () => {
    expect(effectiveLaundryRole("admin", ["laundry_kasir"])).toBe("admin");
    expect(effectiveLaundryRole("laundry_mitra", [])).toBe("laundry_mitra");
  });
  it("kasir sekolah dengan peran tambahan Kasir Laundry", () => {
    expect(effectiveLaundryRole("kasir", ["laundry_kasir"])).toBe("laundry_kasir");
    expect(effectiveLaundryRole("guru", ["laundry_petugas", "laundry_kasir"])).toBe("laundry_kasir");
    expect(effectiveLaundryRole("guru", ["laundry_mitra", "laundry_petugas"])).toBe("laundry_petugas");
  });
  it("tanpa peran laundry", () => {
    expect(effectiveLaundryRole("kasir", [])).toBeNull();
    expect(effectiveLaundryRole("kasir", undefined)).toBeNull();
    expect(effectiveLaundryRole(null, ["bukan_peran"])).toBeNull();
  });
});
