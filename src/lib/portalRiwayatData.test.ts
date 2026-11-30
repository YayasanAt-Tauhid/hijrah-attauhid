import { describe, expect, it } from "vitest";
import { susunRiwayatPortal, type SumberRiwayatPortal } from "./portalRiwayatData";

const USER = "ortu-1";
const ANAK = "anak-1";

function sumber(overrides: Partial<SumberRiwayatPortal> = {}): SumberRiwayatPortal {
  return {
    userId: USER,
    anak: [{ id: ANAK, nama: "Shiraz Almira Sitohang", nis: "71925", nisn: null, kelas_nama: "B11", lembaga_nama: "SD" }],
    receipts: [],
    receiptItems: [],
    pegawai: [],
    transaksi: [],
    pembayaran: [],
    tagihan: [],
    ...overrides,
  };
}

const receipt = (o: Record<string, unknown> = {}) => ({
  id: "r1", receipt_number: "KW-SD-2026-000123", source: "cashier", source_reference: null,
  payment_date: "2026-11-20", payment_method: "Tunai", status: "issued", total_amount: 750000,
  cashier_employee_id: "peg-1", created_at: "2026-11-20T02:15:00Z", ...o,
});
const rItem = (o: Record<string, unknown> = {}) => ({
  id: "ri1", receipt_id: "r1", payment_id: "p1", siswa_id: ANAK, tagihan_id: "t1", line_no: 1, amount: 250000,
  bulan: 11, payment_type_name: "SPP SD", period_label: "November 2026", description: "Pembayaran Piutang SPP SD",
  status: "paid", student_name: "Shiraz Almira Sitohang", student_nis: "71925", student_nisn: null,
  department_name: "SD", ...o,
});

describe("susunRiwayatPortal: kuitansi kasir", () => {
  const data = sumber({
    receipts: [receipt()],
    receiptItems: [
      rItem(),
      rItem({ id: "ri2", payment_id: "p2", tagihan_id: "t2", line_no: 2, bulan: 12, period_label: "Desember 2026" }),
      rItem({ id: "ri3", payment_id: "p3", tagihan_id: "t3", line_no: 3, payment_type_name: "Seragam", bulan: null, period_label: null }),
    ],
    pegawai: [{ id: "peg-1", nama: "Bu Kasir" }],
    pembayaran: ["p1", "p2", "p3"].map((id) => ({
      id, jumlah: 250000, bulan: 11, tanggal_bayar: "2026-11-20", keterangan: "Pembayaran Piutang SPP SD",
      siswa_id: ANAK, jurnal_id: "j1", petugas_id: "peg-1", tagihan_id: null,
      jenis_nama: "SPP SD", jurnal_nomor: "JP-2026-0001", siswa_nama: "Shiraz", siswa_nis: "71925", siswa_nisn: null,
    })),
  });
  const hasil = susunRiwayatPortal(data);

  it("satu kuitansi berisi tiga tagihan menjadi satu kartu", () => {
    expect(hasil).toHaveLength(1);
    expect(hasil[0].items).toHaveLength(3);
    expect(hasil[0].total_amount).toBe(750000);
    expect(hasil[0].status).toBe("paid");
  });

  it("nomor, metode, petugas, dan jam sama dengan kuitansi kasir", () => {
    const kartu = hasil[0];
    expect(kartu.nomor).toBe("KW-SD-2026-000123");
    expect(kartu.metode_label).toBe("Tunai");
    expect(kartu.tanggal).toBe("2026-11-20T02:15:00Z");
    expect(kartu.tanpa_jam).toBeFalsy();
    expect(kartu.receipt).toMatchObject({
      nomorBukti: "KW-SD-2026-000123",
      metode: "Tunai",
      petugasNama: "Bu Kasir",
      tanggalBayar: "2026-11-20",
      receiptStatus: "issued",
      siswa: { nama: "Shiraz Almira Sitohang", nis: "71925" },
      kelasNama: "B11",
      lembagaNama: "SD",
    });
    expect(kartu.receipt.keterangan).toBeUndefined();
    expect(kartu.receipt.items.map((i) => i.jenisNama)).toEqual(["SPP SD", "SPP SD", "Seragam"]);
    expect(kartu.receipt.items[0]).toMatchObject({ bulan: 11, periodeLabel: "November 2026", jumlah: 250000, status: "paid" });
  });

  it("nama item ramah orang tua", () => {
    expect(hasil[0].items[0].nama_item).toBe("SPP SD · November 2026 · Shiraz Almira Sitohang");
    for (const item of hasil[0].items) expect(item.nama_item).not.toContain("Piutang");
  });

  it("baris pembayaran yang sudah punya kuitansi tidak tampil lagi sebagai data lama", () => {
    expect(hasil.filter((k) => k.key.startsWith("lama-"))).toHaveLength(0);
  });
});

describe("susunRiwayatPortal: pembayaran online", () => {
  const midReceipt = receipt({
    id: "r2", receipt_number: "KW-SD-2026-000200", source: "midtrans",
    source_reference: "HAT-20261127-5753C94F169A4419", payment_method: "qris", cashier_employee_id: null,
    payment_date: "2026-11-27", created_at: "2026-11-27T08:41:00Z",
  });
  const midItem = rItem({ id: "ri9", receipt_id: "r2", payment_id: "p9", amount: 200000, payment_type_name: "SPP SD-B11", period_label: "November 2026" });

  it("order dari link kasir (user_id lain) tampil sebagai QRIS dengan jam dari paid_at, bukan Kasir", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [midReceipt],
      receiptItems: [midItem],
      transaksi: [{
        id: "tx9", order_id: "HAT-20261127-5753C94F169A4419", user_id: null, status: "paid",
        payment_type: "qris", total_amount: 200000, biaya_admin: 0, created_at: "2026-11-27T08:30:00Z",
        paid_at: "2026-11-27T08:41:30Z", expired_at: null, gateway_closed_at: null, snap_token: null, items: [],
      }],
    }));
    expect(hasil).toHaveLength(1);
    expect(hasil[0]).toMatchObject({
      metode_label: "QRIS", order_id: "HAT-20261127-5753C94F169A4419", nomor: "KW-SD-2026-000200",
      tanggal: "2026-11-27T08:41:30Z", total_amount: 200000,
    });
    expect(hasil[0].metode_label).not.toBe("Kasir");
    expect(hasil[0].receipt.metode).toBe("QRIS");
    expect(hasil[0].receipt.nomorBukti).toBe("KW-SD-2026-000200");
  });

  it("order lunas milik akun ini yang sudah punya kuitansi tidak muncul dua kali", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [midReceipt],
      receiptItems: [midItem],
      transaksi: [{
        id: "tx9", order_id: "HAT-20261127-5753C94F169A4419", user_id: USER, status: "paid",
        payment_type: "qris", total_amount: 200000, biaya_admin: 4000, created_at: "2026-11-27T08:30:00Z",
        paid_at: "2026-11-27T08:41:30Z", expired_at: null, gateway_closed_at: null, snap_token: "snap",
        items: [{ id: "ti9", nama_item: "SPP SD-B11 Nov", jumlah: 200000, pembayaran_id: "p9", tagihan_id: "t1" }],
      }],
    }));
    expect(hasil).toHaveLength(1);
    expect(hasil[0].key).toBe("kuitansi-r2");
    expect(hasil[0].total_amount).toBe(204000);
    expect(hasil[0].items.map((i) => i.nama_item)).toContain("Biaya Admin");
    expect(hasil[0].receipt.items.map((i) => i.jenisNama)).not.toContain("Biaya Admin");
  });

  it("transaksi milik akun ini yang belum lunas tetap tampil dengan status aslinya", () => {
    const hasil = susunRiwayatPortal(sumber({
      transaksi: [
        { id: "a", order_id: "HAT-A", user_id: USER, status: "expired", payment_type: "qris", total_amount: 200000,
          biaya_admin: 0, created_at: "2026-11-27T08:36:00Z", paid_at: null, expired_at: "2026-11-27T09:36:00Z",
          gateway_closed_at: null, snap_token: "s", items: [] },
        { id: "b", order_id: "HAT-B", user_id: USER, status: "pending", payment_type: null, total_amount: 300000,
          biaya_admin: 0, created_at: "2026-11-28T08:36:00Z", paid_at: null, expired_at: "2026-11-28T09:36:00Z",
          gateway_closed_at: null, snap_token: "s", items: [] },
      ],
    }));
    expect(hasil.map((k) => k.status)).toEqual(["pending", "expired"]);
    expect(hasil[0].has_snap_token).toBe(true);
  });
});

describe("susunRiwayatPortal: keamanan dan data lama", () => {
  it("item kuitansi milik siswa lain tidak ikut dikembalikan", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [receipt()],
      receiptItems: [rItem(), rItem({ id: "lain", payment_id: "px", siswa_id: "anak-orang-lain", student_name: "Orang Lain" })],
    }));
    expect(hasil[0].items).toHaveLength(1);
    expect(hasil[0].total_amount).toBe(250000);
    expect(JSON.stringify(hasil)).not.toContain("Orang Lain");
  });

  it("kuitansi yang seluruhnya milik siswa lain tidak tampil", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [receipt()],
      receiptItems: [rItem({ siswa_id: "anak-orang-lain" })],
    }));
    expect(hasil).toHaveLength(0);
  });

  it("kuitansi void tidak tampil, item void tidak dihitung", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [receipt(), receipt({ id: "rv", receipt_number: "KW-VOID", status: "void" })],
      receiptItems: [rItem(), rItem({ id: "ri2", payment_id: "p2", status: "void" }), rItem({ id: "rv1", receipt_id: "rv", payment_id: "pv" })],
    }));
    expect(hasil).toHaveLength(1);
    expect(hasil[0].total_amount).toBe(250000);
    expect(hasil[0].items).toHaveLength(1);
    expect(hasil[0].receipt.items).toHaveLength(2);
  });

  it("pembayaran lama tanpa kuitansi dikelompokkan per jurnal, tanpa jam, metode dari keterangan", () => {
    const hasil = susunRiwayatPortal(sumber({
      pegawai: [{ id: "peg-1", nama: "Bu Kasir" }],
      pembayaran: [
        { id: "l1", jumlah: 450000, bulan: 9, tanggal_bayar: "2026-09-10", keterangan: "Pembayaran SPP SD September 2026",
          siswa_id: ANAK, jurnal_id: "jA", petugas_id: "peg-1", tagihan_id: null, jenis_nama: "SPP SD",
          jurnal_nomor: "JP-2026-0100", siswa_nama: "Shiraz Almira Sitohang", siswa_nis: "71925", siswa_nisn: null },
        { id: "l2", jumlah: 100000, bulan: null, tanggal_bayar: "2026-09-10", keterangan: "Pembayaran Infaq",
          siswa_id: ANAK, jurnal_id: "jA", petugas_id: "peg-1", tagihan_id: null, jenis_nama: "Infaq",
          jurnal_nomor: "JP-2026-0100", siswa_nama: "Shiraz Almira Sitohang", siswa_nis: "71925", siswa_nisn: null },
        { id: "l3", jumlah: 200000, bulan: 11, tanggal_bayar: "2026-09-01",
          keterangan: "Pembayaran Piutang SPP SD-B11 - Shiraz [Online - HAT-20260901-ABC via qris]",
          siswa_id: ANAK, jurnal_id: "jB", petugas_id: null, tagihan_id: null, jenis_nama: "SPP SD",
          jurnal_nomor: "JP-2026-0090", siswa_nama: "Shiraz Almira Sitohang", siswa_nis: "71925", siswa_nisn: null },
      ],
    }));
    expect(hasil).toHaveLength(2);
    const tunai = hasil.find((k) => k.nomor === "JP-2026-0100")!;
    expect(tunai.items).toHaveLength(2);
    expect(tunai.total_amount).toBe(550000);
    expect(tunai.tanpa_jam).toBe(true);
    expect(tunai.metode_label).toBe("Tunai");
    expect(tunai.receipt).toMatchObject({ petugasNama: "Bu Kasir", nomorBukti: "JP-2026-0100" });
    expect(tunai.receipt.keterangan).toBeUndefined();
    const online = hasil.find((k) => k.nomor === "JP-2026-0090")!;
    expect(online.metode_label).toBe("QRIS");
    expect(online.order_id).toBe("HAT-20260901-ABC");
    expect(online.items[0].nama_item).not.toContain("HAT-");
  });

  it("pembayaran lama yang terwakili transaksi online milik akun ini tidak dobel", () => {
    const hasil = susunRiwayatPortal(sumber({
      transaksi: [{ id: "tx", order_id: "HAT-OLD", user_id: USER, status: "paid", payment_type: "qris",
        total_amount: 450000, biaya_admin: 0, created_at: "2026-09-01T03:00:00Z", paid_at: "2026-09-01T03:05:00Z",
        expired_at: null, gateway_closed_at: null, snap_token: null,
        items: [{ id: "i", nama_item: "SPP SD September", jumlah: 450000, pembayaran_id: "l9", tagihan_id: null }] }],
      pembayaran: [{ id: "l9", jumlah: 450000, bulan: 9, tanggal_bayar: "2026-09-01", keterangan: "x",
        siswa_id: ANAK, jurnal_id: "jX", petugas_id: null, tagihan_id: null, jenis_nama: "SPP SD",
        jurnal_nomor: "JP-1", siswa_nama: "S", siswa_nis: null, siswa_nisn: null }],
    }));
    expect(hasil).toHaveLength(1);
    expect(hasil[0].order_id).toBe("HAT-OLD");
    expect(hasil[0].metode_label).toBe("QRIS");
  });

  it("diurutkan terbaru lebih dulu", () => {
    const hasil = susunRiwayatPortal(sumber({
      receipts: [receipt(), receipt({ id: "r0", receipt_number: "KW-0", created_at: "2026-10-01T02:00:00Z", payment_date: "2026-10-01" })],
      receiptItems: [rItem(), rItem({ id: "x", receipt_id: "r0", payment_id: "p0" })],
    }));
    expect(hasil.map((k) => k.nomor)).toEqual(["KW-SD-2026-000123", "KW-0"]);
  });
});
