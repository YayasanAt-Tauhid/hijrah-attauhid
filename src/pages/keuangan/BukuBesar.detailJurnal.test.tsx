import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useJurnal", () => ({
  fetchBukuBesarSemuaRinci: vi.fn(), useAkunRekening: vi.fn(), useAkunRekeningSemua: vi.fn(),
  useBukuBesar: vi.fn(), useBukuBesarRingkasanSemua: vi.fn(), useJurnalDetailByNomor: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useISAK35", () => ({ useDepartemenGroups: vi.fn() }));

import { MutasiTable } from "./BukuBesar";

afterEach(cleanup);

const rows = [
  { tanggal: "2026-11-30", nomor: "JU-2026-6989", lembaga: "SMP", keterangan: "Reklas", debit: 0, kredit: 1500000, tipe: "normal", saldo: 1500000 },
  { tanggal: "2026-12-01", nomor: "JU-2026-7001", lembaga: "SMP", keterangan: "Koreksi", debit: 100000, kredit: 0, tipe: "koreksi", saldo: 1400000 },
];

it("nomor jurnal di rincian bisa diklik untuk membuka detail jurnal itu", () => {
  const onLihatJurnal = vi.fn();
  render(<MutasiTable saldoAwal={0} rows={rows} onLihatJurnal={onLihatJurnal} />);
  fireEvent.click(screen.getByRole("button", { name: /JU-2026-7001/ }));
  expect(onLihatJurnal).toHaveBeenCalledWith("JU-2026-7001");
  expect(screen.getByText("(koreksi)")).toBeInTheDocument();
});
