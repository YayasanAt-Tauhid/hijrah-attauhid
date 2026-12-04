import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { RupiahInput } from "@/components/shared/RupiahInput";
import { supabase } from "@/integrations/supabase/client";
import { LaundrySiswaPicker } from "@/components/laundry/LaundrySiswaPicker";
import { LaundryStatusBadge } from "@/components/laundry/LaundryStatusBadge";
import { CetakKwitansiLaundryDialog } from "@/components/laundry/CetakKwitansiLaundry";
import { WadiahDepositDialog } from "@/components/laundry/WadiahDepositDialog";
import { RiwayatPembayaranSiswa, RIWAYAT_PEMBAYARAN_KEY } from "@/components/laundry/RiwayatPembayaranSiswa";
import { categoryLabel, useLaundryPrices } from "@/hooks/useLaundry";
import { laundryCashierBills, type SiswaLaundry } from "@/server/laundry";
import { lepasBerurutan, pesanTagihanBerurutan, tagihanSebelumnyaBelumDipilih, urutkanTagihanLaundry } from "@/lib/laundryUrutan";
import { cashierBreakdown, formatQuantity, formatRupiah, isPayable, laundryErrorMessage } from "@/lib/laundry";

export default function LaundryKasir() {
  const qc = useQueryClient();
  const { data: prices } = useLaundryPrices();
  const [siswa, setSiswa] = useState<SiswaLaundry | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [method, setMethod] = useState<"tunai" | "transfer">("tunai");
  const [wadiahUse, setWadiahUse] = useState("0");
  const [roundDown, setRoundDown] = useState(false);
  const [cash, setCash] = useState("");
  const [changeToWadiah, setChangeToWadiah] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositId, setDepositId] = useState<string | null>(null);

  const { data: bills, isLoading } = useQuery({
    queryKey: ["laundry_cashier_bills", siswa?.id],
    enabled: !!siswa,
    queryFn: () => laundryCashierBills({ data: { studentId: siswa!.id } }),
  });

  const payable = useMemo(() => urutkanTagihanLaundry((bills?.orders ?? []).filter(isPayable)), [bills]);
  const waiting = (bills?.orders ?? []).filter((o) => !isPayable(o));
  const totalBill = payable.filter((o) => selected.has(o.id)).reduce((s, o) => s + o.total_price - o.wadiah_used, 0);

  // Pilih semua tagihan yang bisa dibayar saat siswa dipilih.
  useEffect(() => {
    setSelected(new Set(payable.map((o) => o.id)));
  }, [payable]);
  useEffect(() => {
    setWadiahUse(String(Math.min(bills?.wadiahBalance ?? 0, totalBill)));
  }, [bills?.wadiahBalance, totalBill]);

  const b = cashierBreakdown({
    totalBill,
    wadiahBalance: bills?.wadiahBalance ?? 0,
    wadiahUse: Number(wadiahUse || 0),
    roundDown,
    roundingMultiple: bills?.roundingMultiple ?? 500,
    method,
    cashReceived: Number(cash || 0),
    changeToWadiah,
  });

  const reset = () => {
    setCash(""); setRoundDown(false); setChangeToWadiah(false); setMethod("tunai");
    void qc.invalidateQueries({ queryKey: ["laundry_cashier_bills"] });
    void qc.invalidateQueries({ queryKey: ["laundry_orders"] });
    void qc.invalidateQueries({ queryKey: [RIWAYAT_PEMBAYARAN_KEY] });
  };

  const bayar = async () => {
    if (selected.size === 0 || b.error) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("laundry_cashier_pay", {
      p_order_ids: [...selected],
      p_method: method,
      p_cash_received: Number(cash || 0),
      p_wadiah_use: b.wadiahUse,
      p_round_down: roundDown && method === "tunai",
      p_change_to_wadiah: changeToWadiah,
    });
    setBusy(false);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success("Pembayaran tersimpan");
    setReceiptId((data as { id: string }).id);
    reset();
  };

  const pilihSemua = payable.length > 0 && payable.every((o) => selected.has(o.id));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Kasir Laundry</h1>
          <p className="text-sm text-muted-foreground">Terima pembayaran tagihan laundry dan setoran saldo Wadiah, serta cetak ulang kwitansi.</p>
        </div>
        {siswa && (
          <Button variant="outline" onClick={() => setDepositOpen(true)}><Wallet className="mr-2 h-4 w-4" />Setor Wadiah</Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-6">
          <Label className="mb-1 block">Siswa</Label>
          <LaundrySiswaPicker value={siswa} onChange={(s) => { setSiswa(s); setSelected(new Set()); }} autoFocus />
        </CardContent>
      </Card>

      {siswa && (
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Tagihan belum dibayar</CardTitle>
                <p className="text-xs text-muted-foreground">Dibayar berurutan dari cucian terlama.</p>
              </div>
              <span className="text-sm text-muted-foreground">Saldo Wadiah: <b>{formatRupiah(bills?.wadiahBalance)}</b></span>
            </CardHeader>
            <CardContent className="space-y-2">
              {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}
              {!isLoading && payable.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada tagihan yang bisa dibayar.</p>}
              {payable.length > 0 && (
                <label className="flex items-center gap-2 border-b pb-2 text-sm">
                  <Checkbox checked={pilihSemua} onCheckedChange={(c) => setSelected(c ? new Set(payable.map((o) => o.id)) : new Set())} />
                  Pilih semua ({payable.length})
                </label>
              )}
              {payable.map((o) => (
                <label key={o.id} className="flex items-center gap-3 rounded-md px-1 py-1.5 text-sm hover:bg-muted/50">
                  <Checkbox checked={selected.has(o.id)} onCheckedChange={() => {
                    if (selected.has(o.id)) return setSelected(lepasBerurutan(payable, selected, o.id));
                    const lama = tagihanSebelumnyaBelumDipilih(payable, selected, o.id);
                    if (lama) return void toast.warning(pesanTagihanBerurutan(lama.laundry_date));
                    setSelected(new Set(selected).add(o.id));
                  }} />
                  <span className="w-24 shrink-0 text-muted-foreground">{new Date(o.laundry_date + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</span>
                  <span className="flex-1">{categoryLabel(prices, o.category)} · {formatQuantity(o)}</span>
                  <span className="tabular-nums">{formatRupiah(o.total_price - o.wadiah_used)}</span>
                </label>
              ))}
              {waiting.length > 0 && (
                <div className="mt-4 space-y-1 border-t pt-3 text-sm">
                  <p className="font-medium">Belum bisa dibayar</p>
                  {waiting.map((o) => (
                    <div key={o.id} className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span>{new Date(o.laundry_date + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })} · {categoryLabel(prices, o.category)} · {formatRupiah(o.total_price)}</span>
                      <LaundryStatusBadge status={o.status} />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Pembayaran</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex justify-between"><span>Total tagihan dipilih</span><b className="tabular-nums">{formatRupiah(totalBill)}</b></div>

              {bills?.wadiahEnabled && (bills?.wadiahBalance ?? 0) > 0 && (
                <div className="space-y-1">
                  <Label htmlFor="wadiah">Pakai saldo Wadiah (maks. {formatRupiah(Math.min(bills.wadiahBalance, totalBill))})</Label>
                  <RupiahInput id="wadiah" value={wadiahUse} onChange={setWadiahUse} />
                </div>
              )}

              <div className="space-y-1">
                <Label>Cara bayar</Label>
                <RadioGroup value={method} onValueChange={(v) => setMethod(v as "tunai" | "transfer")} className="flex gap-4">
                  <label className="flex items-center gap-2"><RadioGroupItem value="tunai" />Tunai</label>
                  <label className="flex items-center gap-2"><RadioGroupItem value="transfer" />Transfer</label>
                </RadioGroup>
              </div>

              {method === "tunai" && (totalBill - b.wadiahUse) % (bills?.roundingMultiple ?? 500) !== 0 && (
                <label className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2">
                  <Checkbox checked={roundDown} onCheckedChange={(c) => setRoundDown(!!c)} className="mt-0.5" />
                  <span>Bulatkan ke bawah ke kelipatan {formatRupiah(bills?.roundingMultiple ?? 500)}. Selisihnya menjadi sedekah dari yayasan.</span>
                </label>
              )}

              <div className="flex justify-between border-t pt-2">
                <span>Harus dibayar</span><b className="text-lg tabular-nums">{formatRupiah(b.amountDue)}</b>
              </div>
              {b.discount > 0 && <div className="flex justify-between text-emerald-700"><span>Potongan pembulatan</span><span>-{formatRupiah(b.discount)}</span></div>}

              <div className="space-y-1">
                <Label htmlFor="uang">Uang diterima</Label>
                <RupiahInput id="uang" value={cash} onChange={setCash} />
                <div className="flex gap-2 pt-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => setCash(String(b.amountDue))}>Uang pas</Button>
                </div>
              </div>

              {b.change > 0 && (
                <div className="space-y-2 rounded-md bg-muted/50 p-2">
                  <div className="flex justify-between"><span>Kembalian</span><b className="tabular-nums">{formatRupiah(b.change)}</b></div>
                  {bills?.wadiahEnabled && (
                    <label className="flex items-center justify-between gap-2">
                      <span>Simpan kembalian sebagai saldo Wadiah</span>
                      <Switch checked={changeToWadiah} onCheckedChange={setChangeToWadiah} />
                    </label>
                  )}
                </div>
              )}

              {b.error && cash !== "" && <p className="text-red-700">{b.error}</p>}
              <Button className="w-full" disabled={busy || selected.size === 0 || !!b.error} onClick={bayar}>
                {busy ? "Memproses…" : `Terima pembayaran ${formatRupiah(b.amountDue)}`}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {siswa && <RiwayatPembayaranSiswa studentId={siswa.id} onKwitansi={setReceiptId} />}

      {siswa && (
        <WadiahDepositDialog open={depositOpen} onOpenChange={setDepositOpen} siswa={siswa}
          onDone={(txId) => { void qc.invalidateQueries({ queryKey: ["laundry_cashier_bills"] }); if (txId) setDepositId(txId); }} />
      )}

      <CetakKwitansiLaundryDialog
        target={receiptId ? { jenis: "pembayaran", id: receiptId } : depositId ? { jenis: "setoran", id: depositId } : null}
        onClose={() => { setReceiptId(null); setDepositId(null); }}
      />
    </div>
  );
}
