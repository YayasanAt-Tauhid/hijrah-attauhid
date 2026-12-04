import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CetakKwitansiLaundryDialog, type KwitansiLaundryTarget } from "@/components/laundry/CetakKwitansiLaundry";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { laundryReport } from "@/server/laundry";
import { formatRupiah, laundryErrorMessage, laundryMethodLabel } from "@/lib/laundry";

const wib = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const awalBulan = () => wib().slice(0, 8) + "01";

export default function LaundryLaporan() {
  const [from, setFrom] = useState(awalBulan());
  const [kwitansi, setKwitansi] = useState<KwitansiLaundryTarget | null>(null);
  const [to, setTo] = useState(wib());
  const { data, isLoading, error } = useQuery({
    queryKey: ["laundry_report", from, to],
    enabled: !!from && !!to,
    queryFn: () => laundryReport({ data: { from, to } }),
  });
  const kotak = (label: string, nilai: number, ket?: string) => (
    <Card><CardContent className="pt-6">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{formatRupiah(nilai)}</div>
      {ket && <div className="text-xs text-muted-foreground">{ket}</div>}
    </CardContent></Card>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Laporan Laundry</h1>
        <p className="text-sm text-muted-foreground">Pembayaran per periode dan tagihan yang belum dibayar.</p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap gap-3 pt-6">
          <div className="space-y-1"><Label htmlFor="dari">Dari</Label><Input id="dari" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="sampai">Sampai</Label><Input id="sampai" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </CardContent>
      </Card>
      {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}
      {error && <p className="text-sm text-red-700">{laundryErrorMessage(error)}</p>}
      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kotak("Pendapatan laundry", data.totals.total_bill, "Nilai order yang lunas di periode ini")}
            {kotak("Uang masuk dari pembayaran", data.totals.amount_due, "Tunai, transfer, QRIS")}
            {kotak("Dibayar dengan Wadiah", data.totals.wadiah_used)}
            {kotak("Setoran Wadiah bersih", data.totals.deposits, `Potongan pembulatan ${formatRupiah(data.totals.rounding_discount)}`)}
          </div>
          <Tabs defaultValue="metode">
            <TabsList>
              <TabsTrigger value="metode">Per cara bayar</TabsTrigger>
              <TabsTrigger value="transaksi">Daftar pembayaran</TabsTrigger>
              <TabsTrigger value="tunggakan">Belum dibayar</TabsTrigger>
            </TabsList>
            <TabsContent value="metode">
              <Card><CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Cara bayar</TableHead><TableHead className="text-right">Transaksi</TableHead><TableHead className="text-right">Nilai order</TableHead><TableHead className="text-right">Uang masuk</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.byMethod.map((m) => (
                      <TableRow key={m.method}><TableCell>{laundryMethodLabel(m.method)}</TableCell><TableCell className="text-right">{m.count}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatRupiah(m.total_bill)}</TableCell><TableCell className="text-right tabular-nums">{formatRupiah(m.amount_due)}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="transaksi">
              <Card><CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>No.</TableHead><TableHead>Siswa</TableHead><TableHead>Cara</TableHead><TableHead className="text-right">Order</TableHead><TableHead className="text-right">Wadiah</TableHead><TableHead className="text-right">Masuk</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {data.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="whitespace-nowrap text-xs">{new Date(p.paid_at).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</TableCell>
                        <TableCell className="text-xs">{p.receipt_number}</TableCell>
                        <TableCell>{p.siswa?.nama ?? "-"}<div className="text-xs text-muted-foreground">{p.siswa?.kelas ?? ""}</div></TableCell>
                        <TableCell>{laundryMethodLabel(p.method)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatRupiah(p.total_bill)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatRupiah(p.wadiah_used)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatRupiah(p.amount_due)}</TableCell>
                        <TableCell>
                          <Button size="sm" variant="ghost" onClick={() => setKwitansi({ jenis: "pembayaran", id: p.id })}>
                            <Printer className="mr-1 h-4 w-4" />Kwitansi
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="tunggakan">
              <Card>
                <CardHeader><CardTitle className="text-base">Total belum dibayar: {formatRupiah(data.arrears.reduce((s, a) => s + a.amount, 0))}</CardTitle></CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader><TableRow><TableHead>Siswa</TableHead><TableHead>Kelas</TableHead><TableHead className="text-right">Order</TableHead><TableHead>Sejak</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {data.arrears.map((a, i) => (
                        <TableRow key={a.siswa?.id ?? a.legacy_student_id ?? i}>
                          <TableCell>{a.siswa?.nama ?? "(siswa lama belum dipetakan)"}</TableCell>
                          <TableCell>{a.siswa?.kelas ?? "-"}</TableCell>
                          <TableCell className="text-right">{a.count}</TableCell>
                          <TableCell className="text-xs">{new Date(a.oldest + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatRupiah(a.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}
      <CetakKwitansiLaundryDialog target={kwitansi} onClose={() => setKwitansi(null)} />
    </div>
  );
}
