import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = { middleware: () => chain, inputValidator: () => chain, handler: (fn: any) => fn };
    return chain;
  },
}));
vi.mock("./auth", () => ({ authMiddleware: {}, requireContext: (context: any) => context }));
vi.mock("./supabase", () => ({ createAdminClient: () => db }));
import { getPortalRiwayat } from "./portalRiwayat";

type Filter = { kolom: string; nilai: unknown };
const calls: { table: string; filters: Filter[] }[] = [];
let rows: Record<string, unknown[]> = {};

beforeEach(() => {
  calls.length = 0;
  rows = {};
  db.from.mockImplementation((table: string) => {
    const call = { table, filters: [] as Filter[] };
    calls.push(call);
    const q: any = {
      select: () => q, order: () => q, limit: () => q, not: () => q, is: () => q,
      eq: (kolom: string, nilai: unknown) => { call.filters.push({ kolom, nilai }); return q; },
      in: (kolom: string, nilai: unknown) => { call.filters.push({ kolom, nilai }); return q; },
      or: (nilai: unknown) => { call.filters.push({ kolom: "or", nilai }); return q; },
      then: (resolve: any) => resolve({ data: rows[table] ?? [], error: null }),
    };
    return q;
  });
});

const run = (userId: string, data: unknown = {}) => (getPortalRiwayat as any)({ data, context: { userId } });

describe("getPortalRiwayat", () => {
  it("daftar anak diambil dari akun yang login, bukan dari kiriman browser", async () => {
    rows.ortu_siswa = [];
    await run("ortu-1", { anak_ids: ["anak-orang-lain"] });
    const ortu = calls.find((c) => c.table === "ortu_siswa")!;
    expect(ortu.filters).toContainEqual({ kolom: "user_id", nilai: "ortu-1" });
    const semuaFilter = JSON.stringify(calls.map((c) => c.filters));
    expect(semuaFilter).not.toContain("anak-orang-lain");
  });

  it("akun tanpa anak tetap melihat transaksi online miliknya sendiri saja", async () => {
    rows.ortu_siswa = [];
    rows.transaksi_midtrans = [{
      id: "tx", order_id: "HAT-A", user_id: "ortu-1", status: "expired", payment_type: "qris",
      total_amount: 1000, biaya_admin: 0, created_at: "2026-11-27T08:00:00Z", paid_at: null,
      expired_at: null, gateway_closed_at: null, snap_token: null, transaksi_midtrans_item: [],
    }];
    const hasil = await run("ortu-1");
    expect(calls.some((c) => c.table === "payment_receipt_items")).toBe(false);
    expect(calls.some((c) => c.table === "pembayaran")).toBe(false);
    expect(hasil).toHaveLength(1);
    expect(hasil[0].order_id).toBe("HAT-A");
  });

  it("kuitansi dicari lewat item milik anak sendiri", async () => {
    rows.ortu_siswa = [{ siswa_id: "anak-1" }];
    await run("ortu-1");
    const item = calls.find((c) => c.table === "payment_receipt_items")!;
    expect(item.filters).toContainEqual({ kolom: "siswa_id", nilai: ["anak-1"] });
    const bayar = calls.find((c) => c.table === "pembayaran")!;
    expect(bayar.filters).toContainEqual({ kolom: "siswa_id", nilai: ["anak-1"] });
  });
});
