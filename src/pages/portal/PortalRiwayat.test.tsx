import { useEffect } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PortalRiwayat from "./PortalRiwayat";

const mocks = vi.hoisted(() => ({
  download: vi.fn().mockResolvedValue(undefined),
  resume: vi.fn().mockResolvedValue({ success: true, snap_token: "EXISTING-SNAP-TOKEN", order_id: "ORDER-pending" }),
  cancel: vi.fn().mockResolvedValue({ success: true, order_id: "ORDER-pending" }),
  loadMidtrans: vi.fn().mockResolvedValue(undefined),
  exportProps: vi.fn(),
  rows: [...["pending", "failed", "expired", "paid"].map(status => ({
    key: status, order_id: `ORDER-${status}`, nomor: `ORDER-${status}`, metode_label: "QRIS", tanggal: "2026-09-30T08:00:00Z",
    status, payment_type: "qris", total_amount: 450000, biaya_admin: 0,
    expired_at: "2099-12-31T08:00:00Z", gateway_closed_at: null, has_snap_token: true,
    items: [{ id: status, nama_item: "SPP September", jumlah: 450000 }],
    receipt: { items: [{ id: status, jenisNama: "SPP September", jumlah: 450000, bulan: 0 }],
      tanggalBayar: "2026-09-30T08:00:00Z", nomorBukti: `ORDER-${status}`,
      siswa: { nama: "Anak Contoh", nis: "123" }, kelasNama: "9C", lembagaNama: "SMP", metode: "qris" },
  })), {
    key: "kuitansi-r1", order_id: null, nomor: "KW-SD-2026-000123", metode_label: "Tunai", tanggal: "2026-09-20T02:15:00Z",
    status: "paid", payment_type: "Tunai", total_amount: 500000, biaya_admin: 0,
    items: [
      { id: "k1", nama_item: "SPP SD · Oktober 2026 · Anak Contoh", jumlah: 250000 },
      { id: "k2", nama_item: "SPP SD · November 2026 · Anak Contoh", jumlah: 250000 },
    ],
    receipt: { items: [
      { id: "k1", jenisNama: "SPP SD", jumlah: 250000, bulan: 10, periodeLabel: "Oktober 2026", status: "paid" },
      { id: "k2", jenisNama: "SPP SD", jumlah: 250000, bulan: 11, periodeLabel: "November 2026", status: "paid" },
    ], tanggalBayar: "2026-09-20", nomorBukti: "KW-SD-2026-000123", siswa: { nama: "Anak Contoh", nis: "123" },
      kelasNama: "9C", lembagaNama: "SD", metode: "Tunai", petugasNama: "Bu Kasir", receiptStatus: "issued" },
  }, {
    key: "lama-j1", order_id: null, nomor: "JP-2026-0100", metode_label: "Tunai", tanggal: "2026-08-10", tanpa_jam: true,
    status: "paid", payment_type: "Tunai", total_amount: 100000, biaya_admin: 0,
    items: [{ id: "l1", nama_item: "Infaq · Anak Contoh", jumlah: 100000 }],
    receipt: { items: [{ id: "l1", jenisNama: "Infaq", jumlah: 100000, bulan: 0 }], tanggalBayar: "2026-08-10",
      nomorBukti: "JP-2026-0100", siswa: { nama: "Anak Contoh" }, kelasNama: "9C", lembagaNama: "SD", metode: "Tunai" },
  }],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "parent" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/server/payment", () => ({ syncMidtransPaymentStatus: vi.fn(), resumePendingMidtransPayment: mocks.resume, cancelPendingMidtransPayment: mocks.cancel }));
vi.mock("@/server/portalRiwayat", () => ({ getPortalRiwayat: vi.fn() }));
vi.mock("@/hooks/useMidtrans", () => ({ useMidtrans: () => ({ loadMidtrans: mocks.loadMidtrans }) }));
vi.mock("@/lib/router-compat", () => ({ useSearchParams: () => [new URLSearchParams()] }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: mocks.rows, isLoading: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/receiptDownload", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/receiptDownload")>(),
  downloadReceiptPdf: mocks.download,
}));
vi.mock("@/components/shared/PrintKuitansiGabungan", () => ({
  PrintKuitansiGabungan: (props: { onExportReady: (el: HTMLElement) => void }) => {
    mocks.exportProps(props);
    useEffect(() => { props.onExportReady(document.createElement("div")); }, [props.onExportReady]);
    return null;
  },
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Portal receipt eligibility", () => {
  it.each(["pending", "failed", "expired"])("does not offer a receipt for a %s payment", status => {
    render(<PortalRiwayat />);
    if (status !== "pending") fireEvent.click(screen.getByRole("button", { name: /Tampilkan transaksi gagal/ }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`ORDER-${status}`) }));
    expect(screen.queryByRole("button", { name: "Download kwitansi" })).not.toBeInTheDocument();
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("reopens the same pending Snap token and order id instead of creating a new payment", async () => {
    const pay = vi.fn();
    Object.defineProperty(window, "snap", { configurable: true, value: { pay } });
    render(<PortalRiwayat />);
    fireEvent.click(screen.getByRole("button", { name: /ORDER-pending/ }));
    fireEvent.click(screen.getByRole("button", { name: "Lanjutkan Pembayaran" }));
    await waitFor(() => expect(mocks.resume).toHaveBeenCalledWith({ data: { order_id: "ORDER-pending" } }));
    await waitFor(() => expect(pay).toHaveBeenCalledWith("EXISTING-SNAP-TOKEN", expect.any(Object)));
    delete (window as Partial<Window>).snap;
  });

  it("requires explicit confirmation before calling the server-side cancellation", async () => {
    render(<PortalRiwayat />);
    fireEvent.click(screen.getByRole("button", { name: /ORDER-pending/ }));
    fireEvent.click(screen.getByRole("button", { name: "Batalkan Pembayaran" }));
    expect(mocks.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ya, Batalkan Pembayaran" }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith({ data: { order_id: "ORDER-pending" } }));
  });

  it("downloads a paid transaction with the shared cashier receipt and no print popup", async () => {
    render(<PortalRiwayat />);
    const open = vi.spyOn(window, "open");
    fireEvent.click(screen.getByRole("button", { name: /ORDER-paid/ }));
    fireEvent.click(screen.getByRole("button", { name: "Download kwitansi" }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(expect.any(HTMLElement), "ORDER-paid"));
    expect(mocks.exportProps).toHaveBeenCalledWith(expect.objectContaining({
      exportMode: true, nomorBukti: "ORDER-paid", siswa: { nama: "Anak Contoh", nis: "123" },
      items: [{ id: "paid", jenisNama: "SPP September", jumlah: 450000, bulan: 0 }],
    }));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });
});

describe("Portal riwayat tampilan", () => {
  it("memakai judul, subjudul, dan label status yang ringkas", () => {
    render(<PortalRiwayat />);
    expect(screen.getByRole("heading", { level: 1, name: "Riwayat Pembayaran" })).toBeInTheDocument();
    expect(screen.getByText("Semua pembayaran Anda, online maupun di kasir sekolah.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tampilkan transaksi gagal/ }));
    for (const label of ["Menunggu", "Gagal", "Kedaluwarsa"]) {
      expect(screen.getAllByText(label)).toHaveLength(1);
    }
    expect(screen.getAllByText("Berhasil")).toHaveLength(3);
    expect(screen.queryByText("Pembayaran berhasil")).not.toBeInTheDocument();
  });

  it("nominal transaksi tampil pada tiap kartu dan nomor pesanan tetap ada di pemicu", () => {
    render(<PortalRiwayat />);
    const pemicu = screen.getByRole("button", { name: /ORDER-paid/ });
    expect(pemicu).toHaveTextContent(/450\.000/);
    expect(pemicu).toHaveTextContent("Berhasil");
  });
});

describe("Portal riwayat per kuitansi", () => {
  it("transaksi gagal dan kedaluwarsa disembunyikan secara bawaan", () => {
    render(<PortalRiwayat />);
    expect(screen.queryByRole("button", { name: /ORDER-expired/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ORDER-failed/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ORDER-pending/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tampilkan transaksi gagal (2)" }));
    expect(screen.getByRole("button", { name: /ORDER-expired/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sembunyikan transaksi gagal" })).toBeInTheDocument();
  });

  it("satu kuitansi kasir tampil sebagai satu kartu dengan semua tagihannya dan nomor kuitansi", () => {
    render(<PortalRiwayat />);
    const pemicu = screen.getByRole("button", { name: /KW-SD-2026-000123/ });
    expect(pemicu).toHaveTextContent("500.000");
    expect(pemicu).toHaveTextContent("Tunai");
    expect(pemicu).not.toHaveTextContent("Kasir");
    fireEvent.click(pemicu);
    expect(screen.getByText("SPP SD · Oktober 2026 · Anak Contoh")).toBeInTheDocument();
    expect(screen.getByText("SPP SD · November 2026 · Anak Contoh")).toBeInTheDocument();
    expect(screen.getByText("Nomor kuitansi")).toBeInTheDocument();
  });

  it("kwitansi kasir yang diunduh sama dengan kuitansi kasir dan tanpa keterangan jurnal", async () => {
    render(<PortalRiwayat />);
    fireEvent.click(screen.getByRole("button", { name: /KW-SD-2026-000123/ }));
    fireEvent.click(screen.getByRole("button", { name: "Download kwitansi" }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(expect.any(HTMLElement), "KW-SD-2026-000123"));
    const props = mocks.exportProps.mock.calls.at(-1)![0];
    expect(props).toMatchObject({ nomorBukti: "KW-SD-2026-000123", metode: "Tunai", petugasNama: "Bu Kasir", receiptStatus: "issued" });
    expect(props.items).toHaveLength(2);
    expect(props.keterangan).toBeUndefined();
  });

  it("pembayaran lama tanpa jam hanya menampilkan tanggal", () => {
    render(<PortalRiwayat />);
    const pemicu = screen.getByRole("button", { name: /JP-2026-0100/ });
    expect(pemicu).toHaveTextContent("10 Agt 2026 · Tunai");
    expect(pemicu).not.toHaveTextContent("07.00");
  });
});
