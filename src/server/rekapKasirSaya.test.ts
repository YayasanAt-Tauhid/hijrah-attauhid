import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; op: string; column?: string; value?: unknown }>,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  bolehLaporan: false,
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown) => input;
    const q = {
      middleware: () => q,
      inputValidator: (fn: typeof validate) => { validate = fn; return q; },
      handler: (fn: (args: unknown) => unknown) => (args: { data?: unknown }) => fn({ ...args, data: validate(args.data) }),
    };
    return q;
  },
}));

vi.mock("./supabase", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Row) => boolean> = [];
      let rentang: [number, number] | null = null;
      const record = (op: string, column?: string, value?: unknown) => state.calls.push({ table, op, column, value });
      const rows = () => {
        const hasil = (state.tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
        return rentang ? hasil.slice(rentang[0], rentang[1] + 1) : hasil;
      };
      const q: Record<string, unknown> = {
        select: () => { record("select"); return q; },
        eq: (c: string, v: unknown) => { record("eq", c, v); filters.push((r) => r[c] === v); return q; },
        gte: (c: string, v: string) => { record("gte", c, v); filters.push((r) => String(r[c]) >= v); return q; },
        lte: (c: string, v: string) => { record("lte", c, v); filters.push((r) => String(r[c]) <= v); return q; },
        in: (c: string, v: unknown[]) => { record("in", c, v); filters.push((r) => v.includes(r[c])); return q; },
        not: (c: string, op: string, v: unknown) => {
          record("not", c, v);
          if (op === "is" && v === null) filters.push((r) => r[c] !== null && r[c] !== undefined);
          return q;
        },
        order: () => q,
        range: (from: number, to: number) => { record("range", undefined, [from, to]); rentang = [from, to]; return q; },
        limit: () => q,
        maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (v: unknown) => unknown) => resolve({ data: rows(), error: null }),
      };
      return q;
    },
  }),
}));

vi.mock("./auth", () => ({
  authMiddleware: {},
  requireContext: () => ({ userId: "user-1" }),
  requirePermission: async () => "kasir",
  checkPermission: async (_admin: unknown, _userId: string, permission: string) => ({
    role: state.bolehLaporan ? "keuangan" : "kasir",
    allowed: permission === "keuangan.laporan" && state.bolehLaporan,
  }),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(message = "Forbidden: akses ditolak") { super(message); this.name = "ForbiddenError"; }
  },
}));

vi.mock("./midtransSessions", () => ({ closeOnlineSessionsForBills: vi.fn() }));

import { getRekapKasirSaya } from "./pembayaran";

const NAMA_PETUGAS: Record<string, string> = { "peg-1": "Fitri Yanto, S.Si", "peg-2": "Ahmad Kasir" };
const payment = (id: string, tanggal: string, petugas: string | null = "user-1"): Row => ({
  id, jumlah: 450000, tanggal_bayar: tanggal, bulan: 10, keterangan: null, siswa_id: "s1", petugas_id: petugas,
  petugas: petugas && NAMA_PETUGAS[petugas] ? { nama: NAMA_PETUGAS[petugas] } : null,
  jenis_pembayaran: { nama: "SPP SMP" },
  siswa: { nama: "Nailah", nis: "257", nisn: "012", status: "aktif", kelas_siswa: [{ aktif: true, kelas: { nama: "8C" } }] },
  departemen: { kode: "SMP", nama: "SMP" },
  jurnal: { nomor: "JU-1" },
});

beforeEach(() => {
  state.calls = [];
  state.bolehLaporan = false;
  state.tables = {
    users_profile: [{ id: "user-1", pegawai_id: "peg-1" }],
    pegawai: [{ id: "peg-1", nama: "Fitri Yanto, S.Si" }],
    pembayaran: [
      payment("p1", "2026-11-10"),
      payment("p2", "2026-11-11"),
      payment("p3", "2026-11-12", "peg-1"),
      payment("p4", "2026-11-11", "user-lain"),
      payment("p5", "2026-11-20"),
    ],
    payment_receipt_items: [
      { payment_id: "p1", receipt_id: "r1", period_label: "Oktober 2026" },
      { payment_id: "p2", receipt_id: "r1", period_label: "November 2026" },
    ],
    payment_receipts: [{ id: "r1", receipt_number: "KWT-2026-11-0439", payment_method: "bank_transfer" }],
    sekolah: [{ bendahara: "  Hj. Siti Aminah  " }],
  };
});

describe("getRekapKasirSaya", () => {
  it("still accepts a single date", async () => {
    const result = await getRekapKasirSaya({ data: { tanggal: "2026-11-11" } });
    expect(result.items.map((item) => item.id)).toEqual(["p2"]);
    expect(result.tanggal_dari).toBe("2026-11-11");
    expect(result.tanggal_sampai).toBe("2026-11-11");
  });

  it("returns the logged-in cashier's payments inside the date range only", async () => {
    const result = await getRekapKasirSaya({ data: { tanggal_dari: "2026-11-10", tanggal_sampai: "2026-11-12" } });
    expect(result.items.map((item) => item.id).sort()).toEqual(["p1", "p2", "p3"]);
    expect(result.total_penerimaan).toBe(1350000);
    expect(state.calls).toContainEqual({ table: "pembayaran", op: "gte", column: "tanggal_bayar", value: "2026-11-10" });
    expect(state.calls).toContainEqual({ table: "pembayaran", op: "lte", column: "tanggal_bayar", value: "2026-11-12" });
    expect(state.calls).toContainEqual({ table: "pembayaran", op: "in", column: "petugas_id", value: ["user-1", "peg-1"] });
  });

  it("attaches receipt number, payment method and period label with batched lookups", async () => {
    const result = await getRekapKasirSaya({ data: { tanggal_dari: "2026-11-10", tanggal_sampai: "2026-11-12" } });
    const byId = Object.fromEntries(result.items.map((item) => [item.id, item]));
    expect(byId.p1).toMatchObject({ receipt_number: "KWT-2026-11-0439", payment_method: "bank_transfer", periode_label: "Oktober 2026" });
    expect(byId.p2).toMatchObject({ receipt_number: "KWT-2026-11-0439", periode_label: "November 2026" });
    expect(byId.p3).toMatchObject({ receipt_number: null, payment_method: null, periode_label: null });
    const lookups = state.calls.filter((call) => call.op === "select" && call.table.startsWith("payment_receipt"));
    expect(lookups.map((call) => call.table)).toEqual(["payment_receipt_items", "payment_receipts"]);
  });

  it("includes the treasurer name from Profil Yayasan for the signature block", async () => {
    const result = await getRekapKasirSaya({ data: { tanggal: "2026-11-11" } });
    expect(result.bendahara_nama).toBe("Hj. Siti Aminah");
    state.tables.sekolah = [{ bendahara: "   " }];
    expect((await getRekapKasirSaya({ data: { tanggal: "2026-11-11" } })).bendahara_nama).toBeNull();
  });

  it("rejects ranges longer than 31 days", async () => {
    await expect(getRekapKasirSaya({ data: { tanggal_dari: "2026-10-01", tanggal_sampai: "2026-11-11" } }))
      .rejects.toThrow(/31 hari/);
  });
});

describe("getRekapKasirSaya — filter petugas", () => {
  const RANGE = { tanggal_dari: "2026-11-10", tanggal_sampai: "2026-11-12" };
  const tambahPetugasLain = () => {
    state.tables.pembayaran.push(
      payment("q1", "2026-11-11", "peg-2"),
      payment("q2", "2026-11-12", "peg-2"),
      payment("o1", "2026-11-11", null),
    );
  };

  it("kasir tanpa hak Laporan keuangan tidak boleh melihat semua petugas", async () => {
    tambahPetugasLain();
    await expect(getRekapKasirSaya({ data: { ...RANGE, petugas: "semua" } })).rejects.toThrow(/Laporan keuangan/);
    await expect(getRekapKasirSaya({ data: { ...RANGE, petugas: "peg-2" } })).rejects.toThrow(/Laporan keuangan/);
  });

  it("kasir tetap hanya mendapat transaksinya sendiri dan tanpa daftar petugas", async () => {
    tambahPetugasLain();
    const result = await getRekapKasirSaya({ data: RANGE });
    expect(result.items.map((item) => item.id).sort()).toEqual(["p1", "p2", "p3"]);
    expect(result.boleh_lihat_semua).toBe(false);
    expect(result.petugas_opsi).toEqual([]);
    expect(result.mode_petugas).toBe("saya");
  });

  it("role dengan hak Laporan keuangan dapat melihat semua petugas, termasuk pembayaran tanpa petugas", async () => {
    tambahPetugasLain();
    state.bolehLaporan = true;
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "semua" } });
    expect(result.mode_petugas).toBe("semua");
    expect(result.items.map((item) => item.id).sort()).toEqual(["o1", "p1", "p2", "p3", "p4", "q1", "q2"]);
    expect(result.items.find((item) => item.id === "q1")).toMatchObject({ petugas_id: "peg-2", petugas_nama: "Ahmad Kasir" });
    expect(result.petugas_nama).toBeNull();
    expect(result.total_penerimaan).toBe(7 * 450000);
    expect(result.boleh_lihat_semua).toBe(true);
    expect(result.petugas_opsi).toEqual([
      { id: "peg-2", nama: "Ahmad Kasir" },
      { id: "peg-1", nama: "Fitri Yanto, S.Si" },
      // Data lama yang menyimpan auth user id tidak punya nama pegawai.
      { id: "user-1", nama: "Petugas tanpa nama" },
      { id: "user-lain", nama: "Petugas tanpa nama" },
      { id: "tanpa_petugas", nama: "Tanpa petugas" },
    ]);
  });

  it("role dengan hak Laporan keuangan dapat memilih satu petugas", async () => {
    tambahPetugasLain();
    state.bolehLaporan = true;
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "peg-2" } });
    expect(result.mode_petugas).toBe("petugas");
    expect(result.items.map((item) => item.id).sort()).toEqual(["q1", "q2"]);
    expect(result.petugas_nama).toBe("Ahmad Kasir");
    expect(result.total_penerimaan).toBe(900000);
  });

  it("role dengan hak Laporan keuangan yang memilih 'saya' hanya melihat transaksinya sendiri", async () => {
    tambahPetugasLain();
    state.bolehLaporan = true;
    const result = await getRekapKasirSaya({ data: RANGE });
    expect(result.items.map((item) => item.id).sort()).toEqual(["p1", "p2", "p3"]);
    expect(result.petugas_nama).toBe("Fitri Yanto, S.Si");
    expect(result.petugas_opsi.map((o) => o.id)).toContain("peg-2");
  });

  it("melihat semua petugas tidak mewajibkan akun terhubung ke pegawai", async () => {
    tambahPetugasLain();
    state.bolehLaporan = true;
    state.tables.users_profile = [{ id: "user-1", pegawai_id: null }];
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "semua" } });
    expect(result.jumlah_transaksi).toBe(7);
  });
});

describe("getRekapKasirSaya — SPP asrama", () => {
  it("memisahkan jenis SPP menurut kategori asrama yang tersimpan di pembayaran", async () => {
    state.tables.pembayaran = [
      { ...payment("a1", "2026-11-11"), spp_kategori: "asrama" },
      { ...payment("a2", "2026-11-11"), spp_kategori: "non_asrama" },
      { ...payment("a3", "2026-11-11"), spp_kategori: null },
    ];
    const result = await getRekapKasirSaya({ data: { tanggal: "2026-11-11" } });
    const byId = Object.fromEntries(result.items.map((item) => [item.id, item.jenis_nama]));
    expect(byId).toEqual({ a1: "SPP SMP Asrama", a2: "SPP SMP Non Asrama", a3: "SPP SMP" });
  });
});

describe("getRekapKasirSaya — Midtrans dan rekon aplikasi lama", () => {
  const RANGE = { tanggal_dari: "2026-11-10", tanggal_sampai: "2026-11-12" };
  const siapkan = () => {
    state.bolehLaporan = true;
    state.tables.pembayaran = [
      payment("p1", "2026-11-10"),
      payment("q1", "2026-11-11", "peg-2"),
      { ...payment("m1", "2026-11-11", null), keterangan: "Pembayaran Piutang SPP SMP" },
      { ...payment("m2", "2026-11-12", null), keterangan: "Pembayaran Diterima di Muka" },
      { ...payment("r1", "2026-11-11", null), keterangan: "REKON TRANSFER LAMA ATHD-MID-1" },
      { ...payment("r2", "2026-11-12", null), keterangan: "REKON TUNAI LAMA ATHD-2026" },
      { ...payment("x1", "2026-11-12", null), keterangan: "Koreksi manual" },
    ];
    state.tables.transaksi_midtrans_item = [{ pembayaran_id: "m1" }, { pembayaran_id: "m2" }];
  };

  it("Semua petugas ikut menghitung Midtrans, rekon aplikasi lama, dan tanpa petugas", async () => {
    siapkan();
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "semua" } });
    expect(result.jumlah_transaksi).toBe(7);
    const nama = Object.fromEntries(result.items.map((item) => [item.id, item.petugas_nama]));
    expect(nama).toMatchObject({
      m1: "Online (Midtrans)", m2: "Online (Midtrans)",
      r1: "Rekon aplikasi lama", r2: "Rekon aplikasi lama",
      x1: "Tanpa petugas",
    });
    // Petugas loket dulu (urut nama), lalu kelompok khusus di akhir.
    expect(result.petugas_opsi).toEqual([
      { id: "peg-2", nama: "Ahmad Kasir" },
      { id: "user-1", nama: "Petugas tanpa nama" },
      { id: "midtrans", nama: "Online (Midtrans)" },
      { id: "rekon_lama", nama: "Rekon aplikasi lama" },
      { id: "tanpa_petugas", nama: "Tanpa petugas" },
    ]);
  });

  it("dapat memilih Online (Midtrans) saja", async () => {
    siapkan();
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "midtrans" } });
    expect(result.items.map((item) => item.id).sort()).toEqual(["m1", "m2"]);
    expect(result.petugas_nama).toBe("Online (Midtrans)");
  });

  it("dapat memilih Rekon aplikasi lama saja", async () => {
    siapkan();
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "rekon_lama" } });
    expect(result.items.map((item) => item.id).sort()).toEqual(["r1", "r2"]);
  });

  it("kasir tetap tidak melihat pembayaran online", async () => {
    siapkan();
    state.bolehLaporan = false;
    const result = await getRekapKasirSaya({ data: RANGE });
    expect(result.items.map((item) => item.id)).toEqual(["p1"]);
    await expect(getRekapKasirSaya({ data: { ...RANGE, petugas: "midtrans" } })).rejects.toThrow(/Laporan keuangan/);
  });

  it("membaca semua baris walau lebih dari satu halaman", async () => {
    state.bolehLaporan = true;
    state.tables.pembayaran = Array.from({ length: 1203 }, (_, i) => payment(`b${i}`, "2026-11-11", i % 2 ? "peg-2" : null));
    state.tables.transaksi_midtrans_item = [];
    const result = await getRekapKasirSaya({ data: { ...RANGE, petugas: "semua" } });
    expect(result.jumlah_transaksi).toBe(1203);
  });
});

