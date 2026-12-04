import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Check, Plus, RotateCcw, X, Ban } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { laundryListOrders, type LaundryOrderRow } from "@/server/laundry";
import { LaundryStatusBadge } from "@/components/laundry/LaundryStatusBadge";
import { categoryLabel, useLaundryPartners, useLaundryPrices } from "@/hooks/useLaundry";
import { useLaundryRole } from "@/hooks/useLaundryRole";
import {
  canCreateLaundryOrder, canReviewLaundryOrder, formatQuantity, formatRupiah, laundryErrorMessage,
} from "@/lib/laundry";

const STATUS_FILTERS = [
  { value: "SEMUA", label: "Semua status" },
  { value: "MENUNGGU_APPROVAL_MITRA", label: "Menunggu mitra" },
  { value: "BELUM_LUNAS", label: "Belum dibayar" },
  { value: "LUNAS", label: "Lunas" },
  { value: "DITOLAK_MITRA", label: "Ditolak mitra" },
  { value: "DIBATALKAN", label: "Dibatalkan" },
];

type Aksi = { jenis: "tolak"; ids: string[] } | { jenis: "batal"; id: string } | null;

export default function LaundryOrders() {
  const role = useLaundryRole();
  const qc = useQueryClient();
  const isMitra = role === "laundry_mitra";
  const [status, setStatus] = useState(isMitra ? "MENUNGGU_APPROVAL_MITRA" : "SEMUA");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [partnerId, setPartnerId] = useState("SEMUA");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [aksi, setAksi] = useState<Aksi>(null);
  const [alasan, setAlasan] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: prices } = useLaundryPrices();
  const { data: partners } = useLaundryPartners();
  const filter = {
    status: status === "SEMUA" ? null : status,
    from: from || null,
    to: to || null,
    partnerId: partnerId === "SEMUA" ? null : partnerId,
    page,
  };
  const { data, isLoading, error } = useQuery({
    queryKey: ["laundry_orders", filter],
    queryFn: () => laundryListOrders({ data: filter }),
  });
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const reviewable = rows.filter((r) => r.status === "MENUNGGU_APPROVAL_MITRA");
  const canReview = canReviewLaundryOrder(role);

  const refresh = () => {
    setSelected(new Set());
    void qc.invalidateQueries({ queryKey: ["laundry_orders"] });
  };

  const review = async (ids: string[], approve: boolean, reason?: string) => {
    setBusy(true);
    const { data: n, error: e } = await supabase.rpc("laundry_review_orders", {
      p_order_ids: ids, p_approve: approve, p_reason: reason ?? null,
    });
    setBusy(false);
    if (e) return toast.error(laundryErrorMessage(e));
    toast.success(`${n} order ${approve ? "disetujui" : "ditolak"}`);
    setAksi(null); setAlasan("");
    refresh();
  };

  const cancel = async (id: string, reason: string) => {
    setBusy(true);
    const { error: e } = await supabase.rpc("laundry_cancel_order", { p_order_id: id, p_reason: reason });
    setBusy(false);
    if (e) return toast.error(laundryErrorMessage(e));
    toast.success("Order dibatalkan");
    setAksi(null); setAlasan("");
    refresh();
  };

  const resubmit = async (id: string) => {
    const { error: e } = await supabase.rpc("laundry_resubmit_order", { p_order_id: id });
    if (e) return toast.error(laundryErrorMessage(e));
    toast.success("Order diajukan ulang ke mitra");
    refresh();
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const totalHalaman = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{isMitra ? "Order Masuk" : "Order Laundry"}</h1>
          <p className="text-sm text-muted-foreground">
            {isMitra ? "Setujui atau tolak order cucian dari sekolah." : "Daftar order laundry siswa dan statusnya."}
          </p>
        </div>
        {canCreateLaundryOrder(role) && (
          <Button asChild><Link to="/laundry/order-baru"><Plus className="mr-2 h-4 w-4" />Order baru</Link></Button>
        )}
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => { setStatus(v); setPage(0); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="dari">Dari tanggal</Label>
            <Input id="dari" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sampai">Sampai tanggal</Label>
            <Input id="sampai" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} />
          </div>
          {!isMitra && (
            <div className="space-y-1">
              <Label>Mitra</Label>
              <Select value={partnerId} onValueChange={(v) => { setPartnerId(v); setPage(0); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="SEMUA">Semua mitra</SelectItem>
                  {(partners ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </CardContent>
      </Card>

      {canReview && reviewable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-amber-50 p-3 text-sm">
          <span>{selected.size} order dipilih</span>
          <Button size="sm" disabled={busy || selected.size === 0} onClick={() => review([...selected], true)}>
            <Check className="mr-1 h-4 w-4" />Setujui
          </Button>
          <Button size="sm" variant="outline" disabled={busy || selected.size === 0}
            onClick={() => setAksi({ jenis: "tolak", ids: [...selected] })}>
            <X className="mr-1 h-4 w-4" />Tolak
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {canReview && (
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Pilih semua order yang menunggu"
                      checked={reviewable.length > 0 && reviewable.every((r) => selected.has(r.id))}
                      onCheckedChange={(c) => setSelected(c ? new Set(reviewable.map((r) => r.id)) : new Set())}
                    />
                  </TableHead>
                )}
                <TableHead>Tanggal</TableHead>
                <TableHead>Siswa</TableHead>
                <TableHead>Cucian</TableHead>
                {!isMitra && <TableHead>Mitra</TableHead>}
                <TableHead className="text-right">{isMitra ? "Bagian mitra" : "Harga"}</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Memuat…</TableCell></TableRow>}
              {error && <TableRow><TableCell colSpan={8} className="py-8 text-center text-red-600">{laundryErrorMessage(error)}</TableCell></TableRow>}
              {!isLoading && !error && rows.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Belum ada order.</TableCell></TableRow>
              )}
              {rows.map((o: LaundryOrderRow) => (
                <TableRow key={o.id}>
                  {canReview && (
                    <TableCell>
                      {o.status === "MENUNGGU_APPROVAL_MITRA" && (
                        <Checkbox aria-label={`Pilih order ${o.siswa?.nama ?? ""}`} checked={selected.has(o.id)} onCheckedChange={() => toggle(o.id)} />
                      )}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">{new Date(o.laundry_date + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</TableCell>
                  <TableCell>
                    <div className="font-medium">{o.siswa?.nama ?? "(siswa lama belum dipetakan)"}</div>
                    <div className="text-xs text-muted-foreground">{o.siswa?.kelas ?? o.class_snapshot ?? "-"}</div>
                  </TableCell>
                  <TableCell>
                    {categoryLabel(prices, o.category)} · {formatQuantity(o)}
                    {o.notes && <div className="text-xs text-muted-foreground">{o.notes}</div>}
                    {o.rejection_reason && <div className="text-xs text-red-700">Ditolak: {o.rejection_reason}</div>}
                    {o.cancel_reason && <div className="text-xs text-muted-foreground">Batal: {o.cancel_reason}</div>}
                  </TableCell>
                  {!isMitra && <TableCell>{o.partner_name}</TableCell>}
                  <TableCell className="text-right tabular-nums">{formatRupiah(isMitra ? o.vendor_share : o.total_price)}</TableCell>
                  <TableCell><LaundryStatusBadge status={o.status} /></TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {canReview && o.status === "MENUNGGU_APPROVAL_MITRA" && (
                      <>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => review([o.id], true)}>Setujui</Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAksi({ jenis: "tolak", ids: [o.id] })}>Tolak</Button>
                      </>
                    )}
                    {!isMitra && o.status === "DITOLAK_MITRA" && (
                      <Button size="sm" variant="ghost" onClick={() => resubmit(o.id)}><RotateCcw className="mr-1 h-3.5 w-3.5" />Ajukan ulang</Button>
                    )}
                    {!isMitra && ["MENUNGGU_APPROVAL_MITRA", "DITOLAK_MITRA", "DISETUJUI_MITRA"].includes(o.status)
                      && o.wadiah_used === 0 && !o.midtrans_order_id && (
                      <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setAksi({ jenis: "batal", id: o.id })}>
                        <Ban className="mr-1 h-3.5 w-3.5" />Batalkan
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {data && data.total > data.pageSize && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span>Halaman {page + 1} dari {totalHalaman} ({data.total} order)</span>
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
          <Button size="sm" variant="outline" disabled={page + 1 >= totalHalaman} onClick={() => setPage(page + 1)}>Berikutnya</Button>
        </div>
      )}

      <Dialog open={aksi !== null} onOpenChange={(o) => { if (!o) { setAksi(null); setAlasan(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{aksi?.jenis === "tolak" ? `Tolak ${aksi.ids.length} order` : "Batalkan order"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="alasan">Alasan</Label>
            <Textarea id="alasan" value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="Tulis alasannya" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAksi(null); setAlasan(""); }}>Kembali</Button>
            <Button variant="destructive" disabled={busy || !alasan.trim()}
              onClick={() => aksi?.jenis === "tolak" ? review(aksi.ids, false, alasan.trim()) : aksi && cancel(aksi.id, alasan.trim())}>
              {aksi?.jenis === "tolak" ? "Tolak" : "Batalkan order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
