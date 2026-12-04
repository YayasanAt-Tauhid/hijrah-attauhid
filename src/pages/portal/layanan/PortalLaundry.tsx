import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Shirt, Wallet, QrCode } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSearchParams } from "@/lib/router-compat";
import { PortalHero } from "@/components/portal/PortalHero";
import { AnakChips, AnakInfo } from "@/components/portal/AnakChips";
import { usePortalAnak } from "@/hooks/usePortalAnak";
import { LaundryPembayaranTertunda } from "@/components/portal/LaundryPembayaranTertunda";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { categoryLabel, useLaundryPrices } from "@/hooks/useLaundry";
import { laundryCheckout } from "@/server/laundry";
import { lepasBerurutan, pesanTagihanBerurutan, tagihanSebelumnyaBelumDipilih, urutkanTagihanLaundry } from "@/lib/laundryUrutan";
import {
  formatQuantity,
  formatRupiah,
  isPayable,
  laundryErrorMessage,
  laundryMethodLabel,
  laundryStatusLabel,
  ringkasTagihanLaundry,
} from "@/lib/laundry";

const kartu = "rounded-[1.125rem] border bg-card shadow-sm";
const TAB = ["tagihan", "wadiah", "riwayat"] as const;
type Tab = (typeof TAB)[number];

const JENIS_WADIAH: Record<string, string> = {
  deposit: "Setor",
  change_deposit: "Kembalian disimpan",
  payment: "Dipakai bayar",
  refund: "Pengembalian",
  adjustment: "Penyesuaian",
  sedekah: "Pembulatan (sedekah)",
  reversal: "Batal setor",
};

const tanggal = (d: string) =>
  new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

export default function PortalLaundry() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab = (TAB as readonly string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "tagihan";
  const [anakId, setAnakId] = useState("");
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const { data: prices } = useLaundryPrices();

  const { data: semuaAnak = [], isLoading: memuatAnak } = usePortalAnak();
  // Hanya anak yang memakai Laundry: pernah order atau punya saldo/riwayat Wadiah.
  const { data: anak = [], isLoading: memuatPemakai } = useQuery({
    queryKey: ["portal-laundry-anak", semuaAnak.map((a) => a.id).join(",")],
    enabled: semuaAnak.length > 0,
    queryFn: async () => {
      const ids = semuaAnak.map((a) => a.id);
      const [order, saldo, wadiah] = await Promise.all([
        Promise.all(ids.map((id) => supabase.from("laundry_orders").select("id", { count: "exact", head: true }).eq("student_id", id))),
        supabase.from("laundry_wadiah_balances").select("student_id").in("student_id", ids),
        Promise.all(ids.map((id) => supabase.from("laundry_wadiah_transactions").select("id", { count: "exact", head: true }).eq("student_id", id))),
      ]);
      const pakai = new Set<string>((saldo.data ?? []).map((r) => r.student_id));
      ids.forEach((id, i) => { if ((order[i].count ?? 0) > 0 || (wadiah[i].count ?? 0) > 0) pakai.add(id); });
      return semuaAnak.filter((a) => pakai.has(a.id));
    },
  });
  const anakTerpilih = anak.find((a) => a.id === anakId);

  useEffect(() => {
    if (!anakId && anak.length > 0) setAnakId(anak[0].id);
  }, [anak, anakId]);
  useEffect(() => setPilih(new Set()), [anakId]);

  const { data: orders = [], isLoading: memuatTagihan } = useQuery({
    queryKey: ["portal-laundry-orders", anakId],
    enabled: !!anakId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("laundry_orders")
        .select("id, status, category, weight_kg, item_count, total_price, wadiah_used, laundry_date, midtrans_order_id, notes, created_at")
        .eq("student_id", anakId)
        .in("status", ["MENUNGGU_APPROVAL_MITRA", "DISETUJUI_MITRA", "MENUNGGU_PEMBAYARAN"])
        .order("laundry_date", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: saldo = 0 } = useQuery({
    queryKey: ["portal-laundry-saldo", anakId],
    enabled: !!anakId,
    queryFn: async () => {
      const { data, error } = await supabase.from("laundry_wadiah_balances").select("balance").eq("student_id", anakId).maybeSingle();
      if (error) throw error;
      return data?.balance ?? 0;
    },
  });

  const { data: mutasi = [] } = useQuery({
    queryKey: ["portal-laundry-wadiah", anakId],
    enabled: !!anakId && tab === "wadiah",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("laundry_wadiah_transactions")
        .select("id, transaction_type, amount, balance_before, balance_after, method, notes, created_at")
        .eq("student_id", anakId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Riwayat = cucian yang sudah lunas (termasuk data aplikasi lama yang tidak punya kuitansi).
  const { data: lunas = [] } = useQuery({
    queryKey: ["portal-laundry-riwayat", anakId],
    enabled: !!anakId && tab === "riwayat",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("laundry_orders")
        .select("id, category, weight_kg, item_count, total_price, laundry_date, paid_at, payment_method")
        .eq("student_id", anakId)
        .in("status", ["DIBAYAR", "SELESAI"])
        .order("laundry_date", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const ringkas = useMemo(() => ringkasTagihanLaundry(orders), [orders]);
  const terpilih = orders.filter((o) => pilih.has(o.id) && isPayable(o));
  const totalPilih = terpilih.reduce((s, o) => s + o.total_price - o.wadiah_used, 0);
  const bisaDibayar = useMemo(() => urutkanTagihanLaundry(orders.filter(isPayable)), [orders]);

  const segarkan = () => {
    setPilih(new Set());
    for (const k of ["portal-laundry-orders", "portal-laundry-saldo", "portal-laundry-wadiah", "portal-laundry-riwayat", "portal-laundry-ringkas", "portal-laundry-tertunda"]) {
      void qc.invalidateQueries({ queryKey: [k] });
    }
  };

  const bayarWadiah = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("laundry_parent_pay_with_wadiah", { p_order_ids: terpilih.map((o) => o.id) });
      if (error) throw error;
      return data as { receipt_number?: string };
    },
    onSuccess: (r) => {
      toast.success(`Tagihan laundry lunas dengan saldo Wadiah${r?.receipt_number ? ` (${r.receipt_number})` : ""}`);
      segarkan();
    },
    onError: (e) => toast.error(laundryErrorMessage(e)),
  });

  const bayarOnline = useMutation({
    mutationFn: () => laundryCheckout({ data: { orderIds: terpilih.map((o) => o.id) } }),
    onSuccess: (r) => window.location.assign(r.redirect_url),
    onError: (e) => toast.error(laundryErrorMessage(e)),
  });

  const gantiTab = (t: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", t);
    next.delete("order");
    setParams(next, { replace: true });
  };

  // Tagihan dibayar berurutan dari yang terlama, seperti biaya sekolah.
  const toggle = (id: string) => {
    if (pilih.has(id)) return setPilih(lepasBerurutan(bisaDibayar, pilih, id));
    const lama = tagihanSebelumnyaBelumDipilih(bisaDibayar, pilih, id);
    if (lama) return void toast.warning(pesanTagihanBerurutan(lama.laundry_date));
    setPilih(new Set(pilih).add(id));
  };

  const sibuk = bayarWadiah.isPending || bayarOnline.isPending;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 animate-fade-in">
      <PortalHero title="Laundry" subtitle="Tagihan cucian, saldo Wadiah, dan riwayat pembayaran" icon={Shirt} />

      {memuatAnak || (semuaAnak.length > 0 && memuatPemakai) ? (
        <p className="text-sm text-muted-foreground">Memuat…</p>
      ) : semuaAnak.length === 0 ? (
        <p className={cn(kartu, "p-4 text-sm text-muted-foreground")}>Belum ada data anak yang terhubung. Hubungi admin sekolah.</p>
      ) : anak.length === 0 ? (
        <p className={cn(kartu, "p-4 text-sm text-muted-foreground")}>Belum ada data laundry untuk anak Anda.</p>
      ) : (
        <>
          {anak.length > 1 ? (
            <AnakChips anak={anak} selectedId={anakId} onSelect={setAnakId} />
          ) : (
            anakTerpilih && <AnakInfo nama={anakTerpilih.nama} nis={anakTerpilih.nis} kelas={anakTerpilih.kelas} />
          )}

          <section aria-label="Ringkasan laundry" className="grid grid-cols-2 gap-3">
            <div className={cn(kartu, "p-4")}>
              <p className="text-xs font-semibold text-muted-foreground">Belum dibayar</p>
              <p className={cn("text-lg font-bold tabular-nums", ringkas.total > 0 ? "text-red-700" : "text-emerald-800")}>{formatRupiah(ringkas.total)}</p>
              <p className="text-xs text-muted-foreground">{ringkas.count} cucian</p>
            </div>
            <div className={cn(kartu, "p-4")}>
              <p className="text-xs font-semibold text-muted-foreground">Saldo Wadiah</p>
              <p className="text-lg font-bold tabular-nums">{formatRupiah(saldo)}</p>
              <p className="text-xs text-muted-foreground">Titipan untuk bayar laundry</p>
            </div>
          </section>

          <Tabs value={tab} onValueChange={gantiTab}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="tagihan">Tagihan</TabsTrigger>
              <TabsTrigger value="wadiah">Saldo Wadiah</TabsTrigger>
              <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
            </TabsList>

            <TabsContent value="tagihan" className="space-y-3">
              {params.get("order") && (
                <p className={cn(kartu, "p-3 text-sm")}>
                  Pembayaran online sedang diproses. Tagihan akan lunas otomatis setelah pembayaran dikonfirmasi.
                </p>
              )}
              <LaundryPembayaranTertunda studentId={anakId} onChanged={segarkan} />
              {memuatTagihan && <p className="text-sm text-muted-foreground">Memuat…</p>}
              {!memuatTagihan && orders.length === 0 && (
                <p className={cn(kartu, "p-4 text-sm text-muted-foreground")}>Tidak ada tagihan laundry.</p>
              )}
              <ul className="space-y-2">
                {orders.map((o) => {
                  const bisa = isPayable(o);
                  return (
                    <li key={o.id}>
                      <label className={cn(kartu, "flex items-center gap-3 p-3", bisa ? "cursor-pointer" : "opacity-70")}>
                        <Checkbox
                          checked={pilih.has(o.id)}
                          disabled={!bisa || sibuk}
                          onCheckedChange={() => toggle(o.id)}
                          aria-label={`Pilih cucian ${tanggal(o.laundry_date)}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{categoryLabel(prices, o.category)} · {formatQuantity(o)}</span>
                          <span className="block text-xs text-muted-foreground">
                            {tanggal(o.laundry_date)}
                            {bisa ? "" : ` · ${laundryStatusLabel(o.status)}`}
                          </span>
                        </span>
                        <span className="text-right text-sm font-bold tabular-nums">
                          {formatRupiah(o.total_price - o.wadiah_used)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {bisaDibayar.length > 0 && (
                <div className={cn(kartu, "sticky bottom-3 z-10 space-y-3 p-4 shadow-lg")}>
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={sibuk}
                      onClick={() => setPilih(terpilih.length === bisaDibayar.length ? new Set() : new Set(bisaDibayar.map((o) => o.id)))}
                    >
                      {terpilih.length === bisaDibayar.length ? "Batal pilih semua" : "Pilih semua"}
                    </Button>
                    <p className="text-sm">
                      Dipilih: <b className="tabular-nums">{formatRupiah(totalPilih)}</b>
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      disabled={terpilih.length === 0 || sibuk || saldo < totalPilih}
                      onClick={() => bayarWadiah.mutate()}
                      variant="outline"
                    >
                      <Wallet className="mr-2 h-4 w-4" />
                      Bayar dengan Wadiah
                    </Button>
                    <Button disabled={terpilih.length === 0 || sibuk} onClick={() => bayarOnline.mutate()} className="bg-emerald-700 hover:bg-emerald-800">
                      <QrCode className="mr-2 h-4 w-4" />
                      Bayar online (QRIS)
                    </Button>
                  </div>
                  {terpilih.length > 0 && saldo < totalPilih && (
                    <p className="text-xs text-muted-foreground">Saldo Wadiah belum cukup untuk tagihan yang dipilih. Bayar online atau titipkan saldo ke kasir laundry.</p>
                  )}
                </div>
              )}
            </TabsContent>

            <TabsContent value="wadiah">
              <ul className={cn(kartu, "divide-y")}>
                {mutasi.length === 0 && <li className="p-4 text-sm text-muted-foreground">Belum ada transaksi Wadiah.</li>}
                {mutasi.map((t) => {
                  const selisih = t.balance_after - t.balance_before;
                  return (
                  <li key={t.id} className="flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">
                        {JENIS_WADIAH[t.transaction_type] ?? t.transaction_type}
                        {t.method ? ` · ${laundryMethodLabel(t.method)}` : ""}
                      </span>
                      <span className="block text-xs text-muted-foreground">{tanggal(t.created_at)}</span>
                    </span>
                    <span className="text-right">
                      <span className={cn("block text-sm font-bold tabular-nums", selisih < 0 ? "text-red-700" : "text-emerald-800")}>
                        {selisih < 0 ? "−" : "+"}
                        {formatRupiah(Math.abs(selisih))}
                      </span>
                      <span className="block text-xs text-muted-foreground tabular-nums">Saldo {formatRupiah(t.balance_after)}</span>
                    </span>
                  </li>
                  );
                })}
              </ul>
            </TabsContent>

            <TabsContent value="riwayat">
              <ul className={cn(kartu, "divide-y")}>
                {lunas.length === 0 && <li className="p-4 text-sm text-muted-foreground">Belum ada cucian yang lunas.</li>}
                {lunas.map((o) => (
                  <li key={o.id} className="flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{categoryLabel(prices, o.category)} · {formatQuantity(o)}</span>
                      <span className="block text-xs text-muted-foreground">
                        Dicuci {tanggal(o.laundry_date)}
                        {o.paid_at ? ` · dibayar ${tanggal(o.paid_at)}` : ""}
                        {o.payment_method ? ` · ${laundryMethodLabel(o.payment_method)}` : ""}
                      </span>
                    </span>
                    <span className="text-right text-sm font-bold tabular-nums">{formatRupiah(o.total_price)}</span>
                  </li>
                ))}
              </ul>
              {lunas.length === 50 && <p className="mt-2 text-xs text-muted-foreground">Menampilkan 50 cucian terakhir.</p>}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
