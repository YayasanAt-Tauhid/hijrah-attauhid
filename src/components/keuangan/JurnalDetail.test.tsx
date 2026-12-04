import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const m = vi.hoisted(() => ({
  hasil: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown },
  dipanggil: [] as Array<string | null | undefined>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useJurnal", () => ({
  useJurnalDetailByNomor: (nomor?: string | null) => { m.dipanggil.push(nomor); return m.hasil; },
}));

import { JurnalDetailDialog, JurnalDetailIsi, JurnalNomorTombol } from "./JurnalDetail";

const jurnal = {
  id: "j-1", nomor: "JU-2026-6989", tanggal: "2026-11-30", status: "posted",
  keterangan: "Reklasifikasi SPP SMP", referensi: null, total_debit: 1500000, total_kredit: 1500000,
  departemen: { kode: "SMP", nama: "SMP At-Tauhid" }, penginput: { nama: "Bendahara" },
  details: [
    { akun_rekening: { kode: "4101", nama: "Pendapatan SPP" }, keterangan: "Pindah", debit: 1500000, kredit: 0 },
    { akun_rekening: { kode: "4102", nama: "Pendapatan SPP SMP" }, keterangan: null, debit: 0, kredit: 1500000 },
  ],
};

beforeEach(() => {
  m.hasil = { data: undefined, isLoading: false, isError: false, error: null };
  m.dipanggil.length = 0;
});
afterEach(cleanup);

describe("JurnalDetailIsi", () => {
  it("menampilkan kepala jurnal, semua baris akun, dan total", () => {
    render(<JurnalDetailIsi jurnal={jurnal} />);
    expect(screen.getByText("JU-2026-6989")).toBeInTheDocument();
    expect(screen.getByText("SMP")).toBeInTheDocument();
    expect(screen.getByText("Bendahara")).toBeInTheDocument();
    expect(screen.getByText("Reklasifikasi SPP SMP")).toBeInTheDocument();
    expect(screen.getByText("4101 - Pendapatan SPP")).toBeInTheDocument();
    expect(screen.getByText("4102 - Pendapatan SPP SMP")).toBeInTheDocument();
    const total = screen.getByText("Total").closest("tr")!;
    expect(within(total).getAllByText(/1\.500\.000/)).toHaveLength(2);
  });

  it("menyertakan tombol aksi tambahan yang diberikan halaman pemanggil", () => {
    render(<JurnalDetailIsi jurnal={jurnal} aksi={<button>Posting Jurnal</button>} />);
    expect(screen.getByRole("button", { name: "Posting Jurnal" })).toBeInTheDocument();
  });
});

describe("JurnalNomorTombol", () => {
  it("membuka detail dengan nomor jurnal yang diklik", () => {
    const onLihat = vi.fn();
    render(<JurnalNomorTombol nomor="JU-2026-6989" tipe="normal" onLihat={onLihat} />);
    fireEvent.click(screen.getByRole("button", { name: /JU-2026-6989/ }));
    expect(onLihat).toHaveBeenCalledWith("JU-2026-6989");
  });

  it("tetap menampilkan label tipe jurnal selain normal", () => {
    render(<JurnalNomorTombol nomor="JP-2026-1" tipe="penutup" onLihat={() => {}} />);
    expect(screen.getByText("(penutup)")).toBeInTheDocument();
  });
});

describe("JurnalDetailDialog", () => {
  it("memuat jurnal berdasarkan nomor dan menampilkan detailnya, read-only", () => {
    m.hasil = { ...m.hasil, data: jurnal };
    render(<JurnalDetailDialog nomor="JU-2026-6989" onClose={() => {}} />);
    expect(m.dipanggil).toContain("JU-2026-6989");
    expect(screen.getByText("Detail Jurnal")).toBeInTheDocument();
    expect(screen.getByText("4102 - Pendapatan SPP SMP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Print/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Posting/ })).not.toBeInTheDocument();
  });

  it("memberi tahu bila nomor jurnal tidak ditemukan", () => {
    m.hasil = { ...m.hasil, data: null };
    render(<JurnalDetailDialog nomor="JU-TIDAK-ADA" onClose={() => {}} />);
    expect(screen.getByText(/tidak ditemukan/i)).toBeInTheDocument();
  });

  it("tertutup bila tidak ada nomor yang dipilih", () => {
    render(<JurnalDetailDialog nomor={null} onClose={() => {}} />);
    expect(screen.queryByText("Detail Jurnal")).not.toBeInTheDocument();
  });
});
