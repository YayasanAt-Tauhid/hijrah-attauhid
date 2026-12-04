import { describe, expect, it } from "vitest";
import { matchAllowedRole } from "./peranTambahan";

describe("matchAllowedRole", () => {
  it("peran utama didahulukan", () => {
    expect(matchAllowedRole({ role: "admin", peran_tambahan: ["laundry_kasir"] }, ["admin", "laundry_kasir"])).toBe("admin");
  });
  it("peran tambahan dipakai bila peran utama tidak diizinkan", () => {
    expect(matchAllowedRole({ role: "kasir", peran_tambahan: ["laundry_kasir"] }, ["admin", "laundry_kasir"])).toBe("laundry_kasir");
  });
  it("urutan daftar izin menentukan peran tambahan yang dipakai", () => {
    expect(matchAllowedRole({ role: "guru", peran_tambahan: ["laundry_mitra", "laundry_kasir"] }, ["laundry_kasir", "laundry_mitra"])).toBe("laundry_kasir");
  });
  it("tidak cocok", () => {
    expect(matchAllowedRole({ role: "kasir", peran_tambahan: [] }, ["admin"])).toBeNull();
    expect(matchAllowedRole({ role: null, peran_tambahan: null }, ["admin"])).toBeNull();
    expect(matchAllowedRole(null, ["admin"])).toBeNull();
  });
});
