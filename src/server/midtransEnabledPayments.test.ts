import { describe, expect, it } from "vitest";
import { DEFAULT_ENABLED_PAYMENTS, parseEnabledPayments } from "./midtransEnabledPayments";

describe("daftar metode Midtrans Snap", () => {
  it("memuat Bank Mandiri (echannel) dan CIMB Niaga (cimb_va)", () => {
    expect(DEFAULT_ENABLED_PAYMENTS).toEqual(expect.arrayContaining(["echannel", "cimb_va"]));
  });

  it("memuat semua metode yang aktif di dashboard produksi", () => {
    for (const k of ["cimb_va", "bni_va", "bri_va", "echannel", "permata_va", "gopay", "other_qris"]) {
      expect(DEFAULT_ENABLED_PAYMENTS).toContain(k);
    }
  });

  it("env kosong memakai daftar bawaan; env berisi menjadi allowlist", () => {
    expect(parseEnabledPayments(undefined)).toEqual(DEFAULT_ENABLED_PAYMENTS);
    expect(parseEnabledPayments(" , ")).toEqual(DEFAULT_ENABLED_PAYMENTS);
    expect(parseEnabledPayments("gopay, echannel")).toEqual(["gopay", "echannel"]);
  });

});
