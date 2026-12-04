import { describe, expect, it, vi } from "vitest";
import { laundryOrderId, processLaundryNotification } from "./laundryMidtrans";

function fakeAdmin(rpcResult: { data?: unknown; error?: { message: string } | null } = { data: { ok: true }, error: null }) {
  const eq = vi.fn(async () => ({ error: null }));
  const update = vi.fn(() => ({ eq }));
  const rpc = vi.fn(async () => rpcResult);
  const admin = { from: vi.fn(() => ({ update })), rpc };
  return { admin: admin as never, rpc, update };
}

describe("laundryOrderId", () => {
  it("berawalan HAT-LDR- agar dikenali handler Hijrah", () => {
    expect(laundryOrderId(new Date("2026-12-04T01:00:00Z"))).toMatch(/^HAT-LDR-20261204-[0-9A-F]{12}$/);
  });
});

describe("processLaundryNotification", () => {
  it("settlement melunasi dengan waktu bayar WIB", async () => {
    const { admin, rpc } = fakeAdmin();
    const r = await processLaundryNotification(admin, {
      order_id: "HAT-LDR-1", transaction_status: "settlement", gross_amount: "27500.00",
      payment_type: "qris", settlement_time: "2026-12-04 10:15:00",
    });
    expect(r.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("laundry_settle_midtrans", {
      p_order_id: "HAT-LDR-1", p_gross_amount: 27500, p_payment_type: "qris", p_paid_at: "2026-12-04T03:15:00.000Z",
    });
  });

  it("capture yang ditolak fraud tidak melunasi", async () => {
    const { admin, rpc } = fakeAdmin();
    await processLaundryNotification(admin, { order_id: "HAT-LDR-2", transaction_status: "capture", fraud_status: "deny" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("expire melepas sesi agar tagihan bisa dibayar lagi", async () => {
    const { admin, rpc } = fakeAdmin();
    await processLaundryNotification(admin, { order_id: "HAT-LDR-3", transaction_status: "expire" });
    expect(rpc).toHaveBeenCalledWith("laundry_release_midtrans_session", { p_order_id: "HAT-LDR-3", p_status: "expired" });
  });

  it("gagal melunasi → 500 agar Midtrans mengulang", async () => {
    const { admin } = fakeAdmin({ data: null, error: { message: "nominal beda" } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await processLaundryNotification(admin, { order_id: "HAT-LDR-4", transaction_status: "settlement", gross_amount: 1 });
    expect(r.status).toBe(500);
  });
});
