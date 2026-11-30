import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

const inputPembayaran = read("src/pages/keuangan/InputPembayaran.tsx");
const portalRiwayat = read("src/pages/portal/PortalRiwayat.tsx");

describe("label tampil tagihan — riwayat pembayaran kasir", () => {
  it("memuat label tagihan lewat tagihan_id dan menampilkannya di kolom Jenis", () => {
    expect(inputPembayaran).toContain(
      '.select("*, jenis_pembayaran:jenis_id(id, nama, tipe), petugas:petugas_id(nama), jurnal:jurnal_id(nomor), tagihan:tagihan_id(label_tampil)")',
    );
    expect(inputPembayaran).toContain("tagihan?: { label_tampil?: string | null } | null;");
    expect(inputPembayaran).toContain(
      '{ key: "jenis_pembayaran", label: "Jenis", render: (_, r) => r.tagihan?.label_tampil ?? r.jenis_pembayaran?.nama ?? "-" }',
    );
  });

  it("pencarian riwayat ikut mencocokkan teks label yang terlihat", () => {
    expect(inputPembayaran).toContain("row.tagihan?.label_tampil,\n        row.jenis_pembayaran?.nama,");
  });

  it("dialog pembatalan menampilkan label, tetapi keterangan yang disimpan tetap nama jenis", () => {
    expect(inputPembayaran).toContain(
      '{batalTarget.tagihan?.label_tampil ?? batalTarget.jenis_pembayaran?.nama ?? "-"}',
    );
    expect(inputPembayaran).toContain('keterangan: `${batalTarget.jenis_pembayaran?.nama ?? ""}');
  });

  it("kwitansi cetak dan teks pengajuan pembatalan tetap memakai nama jenis (dokumen/data yang disimpan)", () => {
    expect(inputPembayaran).toContain('jenisNama: riwayatPrintTarget.jenis_pembayaran?.nama || "Pembayaran",');
    expect(inputPembayaran).toContain('label: `${r.jenis_pembayaran?.nama ?? "Pembayaran"}');
    expect(inputPembayaran).not.toMatch(/riwayatPrintTarget\.tagihan/);
  });
});

describe("label tampil tagihan — riwayat pembayaran portal orang tua", () => {
  // Sejak riwayat portal dibangun dari kuitansi resmi (30 Nov 2026), label
  // disusun di src/lib/portalRiwayatData.ts; perilakunya diuji di
  // portalRiwayatData.test.ts. Kontrak di sini hanya menjaga sumbernya.
  const portalData = read("src/lib/portalRiwayatData.ts");
  const portalServer = read("src/server/portalRiwayat.ts");

  it("memuat label dari tagihan dan memakainya sebagai nama item di daftar", () => {
    expect(portalServer).toContain("label_tampil, siswa_id, pembayaran!pembayaran_tagihan_id_fkey(jumlah)");
    expect(portalData).toContain("label: bill?.label_tampil");
    expect(portalRiwayat).toContain("getPortalRiwayat");
  });

  it("kwitansi portal memakai nama jenis dan tidak menampilkan keterangan jurnal", () => {
    expect(portalData).toContain("jenisNama: i.payment_type_name");
    expect(portalData).toContain('jenisNama: p.jenis_nama || "Pembayaran"');
    expect(portalData).not.toMatch(/keterangan:\s*(p|r|tx|pertama)\./);
  });
});
