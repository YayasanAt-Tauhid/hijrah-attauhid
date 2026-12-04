import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Printer, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { WadiahDepositDialog } from "@/components/laundry/WadiahDepositDialog";
import { CetakKwitansiLaundryDialog, type KwitansiLaundryTarget } from "@/components/laundry/CetakKwitansiLaundry";
import { laundryWadiahHistory, laundryWadiahList, type SiswaLaundry, type WadiahTx } from "@/server/laundry";
import { useLaundryRole } from "@/hooks/useLaundryRole";
import { formatRupiah, isLaundryManager, laundryErrorMessage, laundryMethodLabel } from "@/lib/laundry";

const JENIS: Record<string, string> = {
  deposit: "Setor",
  change_deposit: "Kembalian disimpan",
  payment: "Dipakai bayar",
  refund: "Pengembalian",
  adjustment: "Penyesuaian",
  sedekah: "Pembulatan (sedekah)",
  reversal: "Batal setor",
};

export default function LaundryWadiah() {
  const role = useLaundryRole();
  const [kwitansi, setKwitansi] = useState<KwitansiLaundryTarget | null>(null);
  const qc = useQueryClient();
  const [onlyPositive, setOnlyPositive] = useState(true);
  const [cari, setCari] = useState("");
  const [siswa, setSiswa] = useState<SiswaLaundry | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [batal, setBatal] = useState<WadiahTx | null>(null);
  const [alasan, setAlasan] = useState("");

  const { data: list, isLoading } = useQuery({
    queryKey: ["laundry_wadiah_list", onlyPositive],
    queryFn: () => laundryWadiahList({ data: { onlyPositive } }),
  });
  const { data: hist } = useQuery({
    queryKey: ["laundry_wadiah_history", siswa?.id],
    enabled: !!siswa,
    queryFn: () => laundryWadiahHistory({ data: { studentId: siswa!.id } }),
  });

  const rows = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return (list?.rows ?? []).filter((r) => !q || r.nama.toLowerCase().includes(q) || (r.nis ?? "").includes(q) || (r.kelas ?? "").toLowerCase().includes(q));
  }, [list, cari]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["laundry_wadiah_list"] });
    void qc.invalidateQueries({ queryKey: ["laundry_wadiah_history"] });
  };

  const batalkan = async () => {
    if (!batal) return;
    const { error } = await supabase.rpc("laundry_wadiah_reverse_deposit", { p_transaction_id: batal.id, p_reason: alasan.trim() });
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success("Setoran dibatalkan");
    setBatal(null); setAlasan(""); refresh();
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Saldo Wadiah Laundry</h1>
        <p className="text-sm text-muted-foreground">Titipan orang tua untuk membayar laundry. Total saldo: <b>{formatRupiah(list?.total)}</b></p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="space-y-3">
            <CardTitle className="text-base">Daftar saldo</CardTitle>
            <div className="flex flex-wrap items-center gap-3">
              <Input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari nama, NIS, atau kelas" className="max-w-xs" />
              <label className="flex items-center gap-2 text-sm"><Switch checked={onlyPositive} onCheckedChange={setOnlyPositive} />Hanya yang bersaldo</label>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Siswa</TableHead><TableHead>Kelas</TableHead><TableHead className="text-right">Saldo</TableHead></TableRow></TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Memuat…</TableCell></TableRow>}
                {rows.map((r) => (
                  <TableRow key={r.id} className={`cursor-pointer ${siswa?.id === r.id ? "bg-muted" : ""}`} onClick={() => setSiswa(r)}>
                    <TableCell className="font-medium">{r.nama}</TableCell>
                    <TableCell>{r.kelas ?? "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatRupiah(r.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">{siswa ? `Riwayat ${siswa.nama}` : "Pilih siswa untuk melihat riwayat"}</CardTitle>
            {siswa && <Button size="sm" onClick={() => setDepositOpen(true)}><Wallet className="mr-2 h-4 w-4" />Setor</Button>}
          </CardHeader>
          <CardContent className="p-0">
            {siswa && (
              <Table>
                <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Jenis</TableHead><TableHead className="text-right">Nominal</TableHead><TableHead className="text-right">Saldo</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {(hist?.rows ?? []).map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap text-xs">{new Date(t.created_at).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</TableCell>
                      <TableCell>
                        {JENIS[t.transaction_type] ?? t.transaction_type}{t.method ? ` · ${laundryMethodLabel(t.method)}` : ""}
                        {t.notes && <div className="text-xs text-muted-foreground">{t.notes}</div>}
                        {t.reversed && <div className="text-xs text-red-700">Sudah dibatalkan</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{t.balance_after < t.balance_before ? "-" : ""}{formatRupiah(Math.abs(t.balance_after - t.balance_before))}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatRupiah(t.balance_after)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {t.transaction_type === "deposit" && (
                          <Button size="sm" variant="ghost" onClick={() => setKwitansi({ jenis: "setoran", id: t.id })}>
                            <Printer className="mr-1 h-4 w-4" />Kwitansi
                          </Button>
                        )}
                        {isLaundryManager(role) && t.transaction_type === "deposit" && !t.reversed && (
                          <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setBatal(t)}>Batalkan</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {siswa && (
        <WadiahDepositDialog open={depositOpen} onOpenChange={setDepositOpen} siswa={siswa}
          onDone={(txId) => { refresh(); if (txId) setKwitansi({ jenis: "setoran", id: txId }); }} />
      )}
      <CetakKwitansiLaundryDialog target={kwitansi} onClose={() => setKwitansi(null)} />

      <Dialog open={!!batal} onOpenChange={(o) => { if (!o) { setBatal(null); setAlasan(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Batalkan setoran {formatRupiah(batal?.amount)}</DialogTitle></DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="alasan-batal">Alasan</Label>
            <Textarea id="alasan-batal" value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. salah input nominal" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatal(null)}>Kembali</Button>
            <Button variant="destructive" disabled={!alasan.trim()} onClick={batalkan}>Batalkan setoran</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
