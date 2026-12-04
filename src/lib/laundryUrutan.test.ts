import { describe, expect, it } from "vitest";
import { lepasBerurutan, pilihanMelompat, tagihanSebelumnyaBelumDipilih, urutkanTagihanLaundry } from "./laundryUrutan";

const o = (id: string, laundry_date: string, created_at = "2026-12-01T00:00:00Z") => ({ id, laundry_date, created_at });
const daftar = [o("c", "2026-11-20"), o("a", "2026-11-02"), o("b2", "2026-11-10", "2026-11-10T05:00:00Z"), o("b1", "2026-11-10", "2026-11-10T01:00:00Z")];

describe("urutan tagihan laundry", () => {
  it("mengurutkan dari tanggal laundry terlama, lalu waktu dibuat", () => {
    expect(urutkanTagihanLaundry(daftar).map((x) => x.id)).toEqual(["a", "b1", "b2", "c"]);
  });

  it("tagihan lebih baru tidak bisa dipilih sebelum tagihan lama dipilih", () => {
    const urut = urutkanTagihanLaundry(daftar);
    expect(tagihanSebelumnyaBelumDipilih(urut, new Set(), "a")).toBeNull();
    expect(tagihanSebelumnyaBelumDipilih(urut, new Set(), "b1")?.id).toBe("a");
    expect(tagihanSebelumnyaBelumDipilih(urut, new Set(["a"]), "b2")?.id).toBe("b1");
    expect(tagihanSebelumnyaBelumDipilih(urut, new Set(["a", "b1", "b2"]), "c")).toBeNull();
  });

  it("melepas tagihan lama ikut melepas tagihan sesudahnya", () => {
    const urut = urutkanTagihanLaundry(daftar);
    expect([...lepasBerurutan(urut, new Set(["a", "b1", "b2", "c"]), "b1")].sort()).toEqual(["a"]);
  });

  it("mendeteksi pilihan yang melompati tagihan lama", () => {
    const urut = urutkanTagihanLaundry(daftar);
    expect(pilihanMelompat(urut, ["a", "b1"])).toBeNull();
    expect(pilihanMelompat(urut, ["c", "a", "b2", "b1"])).toBeNull();
    expect(pilihanMelompat(urut, ["a", "c"])?.id).toBe("b1");
    expect(pilihanMelompat(urut, ["b1"])?.id).toBe("a");
  });
});
