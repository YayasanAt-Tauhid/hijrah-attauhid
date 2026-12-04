import { describe, expect, it } from "vitest";
import { petaPortalAnak } from "./portalAnak";

describe("petaPortalAnak", () => {
  it("mengambil kelas aktif dan melewati baris tanpa siswa", () => {
    expect(petaPortalAnak([
      { siswa: { id: "a", nama: " Ahmad ", nis: "1", kelas_siswa: [
        { aktif: false, kelas: { nama: "6A" } }, { aktif: true, kelas: { nama: "7A" } }] } },
      { siswa: { id: "b", nama: "Siti", nis: null, kelas_siswa: [] } },
      { siswa: null },
    ])).toEqual([
      { id: "a", nama: "Ahmad", nis: "1", kelas: "7A" },
      { id: "b", nama: "Siti", nis: null, kelas: null },
    ]);
  });
});
