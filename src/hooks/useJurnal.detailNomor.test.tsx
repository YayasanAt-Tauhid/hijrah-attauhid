import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useJurnalDetailByNomor } from "./useJurnal";

const m = vi.hoisted(() => ({
  calls: [] as Array<[string, ...unknown[]]>,
  jurnal: null as unknown,
  details: [] as unknown[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      m.calls.push(["from", table]);
      const q: Record<string, (...args: unknown[]) => unknown> = {};
      for (const method of ["select", "eq"]) q[method] = (...args: unknown[]) => { m.calls.push([method, ...args]); return q; };
      q.maybeSingle = () => Promise.resolve({ data: m.jurnal, error: null });
      q.order = () => Promise.resolve({ data: m.details, error: null });
      return q;
    },
  },
}));

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
beforeEach(() => { m.calls.length = 0; m.jurnal = null; m.details = []; });
afterEach(cleanup);

describe("useJurnalDetailByNomor", () => {
  it("mencari jurnal berdasarkan nomor lalu memuat baris akunnya", async () => {
    m.jurnal = { id: "j-9", nomor: "JU-2026-6989" };
    m.details = [{ akun_rekening: { kode: "4101" } }];
    const { result } = renderHook(() => useJurnalDetailByNomor("JU-2026-6989"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(m.calls).toEqual(expect.arrayContaining([
      ["from", "jurnal"], ["eq", "nomor", "JU-2026-6989"],
      ["from", "jurnal_detail"], ["eq", "jurnal_id", "j-9"],
    ]));
    expect(result.current.data).toMatchObject({ id: "j-9", details: [{ akun_rekening: { kode: "4101" } }] });
  });

  it("mengembalikan null bila nomor tidak ada, tanpa memuat baris akun", async () => {
    const { result } = renderHook(() => useJurnalDetailByNomor("JU-X"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(m.calls).not.toContainEqual(["from", "jurnal_detail"]);
  });

  it("tidak memuat apa pun bila nomor kosong", () => {
    renderHook(() => useJurnalDetailByNomor(null), { wrapper });
    expect(m.calls).toHaveLength(0);
  });
});
