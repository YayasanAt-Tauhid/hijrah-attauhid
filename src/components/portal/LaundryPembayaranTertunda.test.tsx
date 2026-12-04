import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  pending: vi.fn(),
  resume: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("@/server/laundry", () => ({
  laundryPendingOnline: m.pending,
  laundryResumeCheckout: m.resume,
  laundryCancelCheckout: m.cancel,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { LaundryPembayaranTertunda } from "./LaundryPembayaranTertunda";

function tampil(onChanged = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LaundryPembayaranTertunda studentId="s1" onChanged={onChanged} />
    </QueryClientProvider>,
  );
  return onChanged;
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("LaundryPembayaranTertunda", () => {
  it("tidak tampil bila tidak ada pembayaran tertunda", async () => {
    m.pending.mockResolvedValue([]);
    tampil();
    await waitFor(() => expect(m.pending).toHaveBeenCalled());
    expect(screen.queryByText("Pembayaran online belum selesai")).not.toBeInTheDocument();
  });

  it("Lanjutkan membuka lagi halaman Midtrans yang sama", async () => {
    m.pending.mockResolvedValue([{ order_id: "HAT-LDR-1", amount: 43610, order_count: 1, created_at: "2026-12-04T19:05:24Z", can_resume: true }]);
    m.resume.mockResolvedValue({ redirect_url: "https://app.midtrans.com/snap/v4/redirection/abc" });
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...window.location, assign }, writable: true });
    tampil();
    fireEvent.click(await screen.findByRole("button", { name: /Lanjutkan pembayaran/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://app.midtrans.com/snap/v4/redirection/abc"));
    expect(m.resume).toHaveBeenCalledWith({ data: { orderId: "HAT-LDR-1" } });
  });

  it("Batalkan perlu konfirmasi lalu melepas cucian", async () => {
    m.pending.mockResolvedValue([{ order_id: "HAT-LDR-1", amount: 43610, order_count: 1, created_at: "2026-12-04T19:05:24Z", can_resume: true }]);
    m.cancel.mockResolvedValue({ ok: true });
    const onChanged = tampil();
    fireEvent.click(await screen.findByRole("button", { name: /Batalkan/ }));
    expect(m.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Ya, batalkan/ }));
    await waitFor(() => expect(m.cancel).toHaveBeenCalledWith({ data: { orderId: "HAT-LDR-1" } }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("lewat batas waktu: hanya bisa dibatalkan", async () => {
    m.pending.mockResolvedValue([{ order_id: "HAT-LDR-1", amount: 43610, order_count: 1, created_at: "2026-12-01T19:05:24Z", can_resume: false }]);
    tampil();
    await screen.findByText(/Batas waktunya sudah habis/);
    expect(screen.queryByRole("button", { name: /Lanjutkan pembayaran/ })).not.toBeInTheDocument();
  });
});
