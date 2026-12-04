import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { laundryPartnerSettlements, type PartnerSettlementSummary } from "@/server/laundry";
import { formatRupiah, laundryErrorMessage } from "@/lib/laundry";

const hariIni = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const tgl = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-");

export default function LaundrySetoranMitra() {
  const qc = useQueryClient();
  const [periodEnd, setPeriodEnd] = useState(hariIni());
  const [target, setTarget] = useState<PartnerSettlementSummary | null>(null);
  const [paidOn, setPaidOn] = useState(hariIni());
  const [adjustment, setAdjustment] = useState("0");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["laundry_settlements", periodEnd],
    queryFn: () => laundryPartnerSettlements({ data: { periodEnd } }),
  });

  const simpan = async () => {
    if (!target) return;
    setBusy(true);
    const { data: r, error } = await supabase.rpc("laundry_record_partner_settlement", {
      p_partner_id: target.partner_id, p_period_end: periodEnd, p_paid_on: paidOn,
      p_adjustment: Number(adjustment || 0), p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error(laundryErrorMessage(error));
    const res = r as { order_count: number; amount_paid: number };
    toast.success(`Setoran ${formatRupiah(res.amount_paid)} untuk ${res.order_count} order tercatat`);
    setTarget(null); setNotes(""); setAdjustment("0");
    void qc.invalidateQueries({ queryKey: ["laundry_settlements"] });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Setoran Bagi Hasil Mitra</h1>
        <p className="text-sm text-muted-foreground">
          Bagian mitra dari order yang sudah disetujui mitra, dihitung per tanggal laundry tanpa menunggu orang tua membayar. Setiap order hanya bisa disetor sekali; jurnal beban mitra dibuat otomatis.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div className="space-y-1">
            <Label htmlFor="sampai">Order disetujui sampai tanggal laundry</Label>
            <Input id="sampai" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        {(data ?? []).map((p) => (
          <Card key={p.partner_id}>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-base">{p.name}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Belum disetor: {p.unsettled_count} order{p.oldest_date ? ` sejak ${tgl(p.oldest_date)}` : ""}
                </p>
              </div>
              <div className="text-right">
                <div className="text-lg font-semibold tabular-nums">{formatRupiah(p.unsettled_share)}</div>
                <Button size="sm" disabled={p.unsettled_count === 0} onClick={() => setTarget(p)}>Catat setoran</Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Periode</TableHead><TableHead>Dibayar</TableHead><TableHead className="text-right">Order</TableHead><TableHead className="text-right">Nominal</TableHead></TableRow></TableHeader>
                <TableBody>
                  {p.history.length === 0 && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Belum ada riwayat setoran.</TableCell></TableRow>}
                  {p.history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-xs">{tgl(h.period_start)} – {tgl(h.period_end)}{h.is_legacy ? " (aplikasi lama)" : ""}{h.notes ? <div className="text-muted-foreground">{h.notes}</div> : null}</TableCell>
                      <TableCell className="text-xs">{tgl(h.paid_on)}</TableCell>
                      <TableCell className="text-right">{h.order_count}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatRupiah(h.amount_paid)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!target} onOpenChange={(o) => { if (!o) setTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Catat setoran ke {target?.name}</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p>{target?.unsettled_count} order disetujui sampai {tgl(periodEnd)}, bagian mitra <b>{formatRupiah(target?.unsettled_share)}</b>.</p>
            <div className="space-y-1">
              <Label htmlFor="bayar">Tanggal dibayar ke mitra</Label>
              <Input id="bayar" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="adj">Penyesuaian (boleh minus, mis. -5000)</Label>
              <Input id="adj" inputMode="numeric" value={adjustment} onChange={(e) => setAdjustment(e.target.value.replace(/[^0-9-]/g, ""))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat">Catatan {Number(adjustment || 0) !== 0 ? "(wajib)" : "(opsional)"}</Label>
              <Input id="cat" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <p className="font-medium">Dibayar: {formatRupiah((target?.unsettled_share ?? 0) + Number(adjustment || 0))}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>Batal</Button>
            <Button disabled={busy || (Number(adjustment || 0) !== 0 && !notes.trim())} onClick={simpan}>Simpan setoran</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
