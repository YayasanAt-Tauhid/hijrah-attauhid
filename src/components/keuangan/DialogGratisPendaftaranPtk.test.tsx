import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), close: vi.fn(), done: vi.fn(), ok: vi.fn(), fail: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/hooks/useKeuangan", () => ({ formatRupiah: (n: number) => `Rp ${n}` }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.fail } }));
import { DialogGratisPendaftaranPtk } from "./DialogGratisPendaftaranPtk";

const siswa = { id: "siswa-1", nama: "Syifa" };

function mount() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DialogGratisPendaftaranPtk open siswa={siswa} nominal={300000} onClose={m.close} onSuccess={m.done} />
    </QueryClientProvider>,
  );
}
const submit = () => screen.getByRole("button", { name: "Gratiskan pendaftaran" });

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockImplementation(async (fn: string) => {
    if (fn === "spmb_cari_pegawai_ptk") return { data: [{ id: "peg-1", nama: "Tatik" }], error: null };
    if (fn === "spmb_gratiskan_pendaftaran_ptk") return { data: { nomor_jurnal: "JPI-2026-1", pegawai_nama: "Tatik" }, error: null };
    return { data: null, error: null };
  });
});
afterEach(cleanup);

async function pilihPegawai() {
  fireEvent.change(screen.getByLabelText("Cari pegawai (orang tua PTK) *"), { target: { value: "tat" } });
  fireEvent.click(await screen.findByRole("button", { name: "Tatik" }));
}

describe("DialogGratisPendaftaranPtk", () => {
  it("menampilkan nama calon murid dan nominal yang digratiskan", () => {
    mount();
    expect(screen.getByText("Syifa")).toBeInTheDocument();
    expect(screen.getByText(/Rp 300000/)).toBeInTheDocument();
  });

  it("tombol nonaktif sampai pegawai dipilih dan tautan bukti valid", async () => {
    mount();
    expect(submit()).toBeDisabled();
    await pilihPegawai();
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Tautan bukti PTK *"), { target: { value: "bukan-link" } });
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Tautan bukti PTK *"), { target: { value: "https://drive.google.com/x" } });
    expect(submit()).toBeEnabled();
  });

  it("memanggil fungsi database dengan data yang benar lalu menutup dialog", async () => {
    mount();
    await pilihPegawai();
    fireEvent.change(screen.getByLabelText("Tautan bukti PTK *"), { target: { value: " https://drive.google.com/x " } });
    fireEvent.change(screen.getByLabelText("Catatan"), { target: { value: "  SK pegawai  " } });
    fireEvent.click(submit());
    await waitFor(() =>
      expect(m.rpc).toHaveBeenCalledWith("spmb_gratiskan_pendaftaran_ptk", {
        p_siswa_id: "siswa-1",
        p_pegawai_id: "peg-1",
        p_dokumen_url: "https://drive.google.com/x",
        p_catatan: "SK pegawai",
      }),
    );
    await waitFor(() => expect(m.done).toHaveBeenCalled());
    expect(m.close).toHaveBeenCalled();
    expect(m.ok).toHaveBeenCalledWith(expect.stringContaining("JPI-2026-1"));
  });

  it("menampilkan galat dari server dan tetap membuka dialog", async () => {
    m.rpc.mockImplementation(async (fn: string) => {
      if (fn === "spmb_cari_pegawai_ptk") return { data: [{ id: "peg-1", nama: "Tatik" }], error: null };
      return { data: null, error: { message: "Calon murid sudah memiliki pembayaran pendaftaran" } };
    });
    mount();
    await pilihPegawai();
    fireEvent.change(screen.getByLabelText("Tautan bukti PTK *"), { target: { value: "https://drive.google.com/x" } });
    fireEvent.click(submit());
    await waitFor(() => expect(m.fail).toHaveBeenCalledWith("Calon murid sudah memiliki pembayaran pendaftaran"));
    expect(m.close).not.toHaveBeenCalled();
  });
});
