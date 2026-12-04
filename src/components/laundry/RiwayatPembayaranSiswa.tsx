import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { laundryStudentPayments } from "@/server/laundry";
import { formatRupiah, laundryMethodLabel } from "@/lib/laundry";

export const RIWAYAT_PEMBAYARAN_KEY = "laundry_student_payments";

/** Riwayat pembayaran tagihan laundry satu siswa di halaman Kasir, dengan cetak ulang kwitansi. */
export function RiwayatPembayaranSiswa({ studentId, onKwitansi }: { studentId: string; onKwitansi: (paymentId: string) => void }) {
  const { data, isLoading, error } = useQuery({
    queryKey: [RIWAYAT_PEMBAYARAN_KEY, studentId],
    queryFn: () => laundryStudentPayments({ data: { studentId } }),
  });
  const rows = data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Riwayat pembayaran</CardTitle>
        <p className="text-sm text-muted-foreground">
          Semua pembayaran tagihan siswa ini sejak pindah ke Hijrah (kasir, Wadiah dari portal, dan online). Setoran Wadiah ada di menu Wadiah.
        </p>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading && <p className="px-6 pb-6 text-sm text-muted-foreground">Memuat…</p>}
        {error && <p className="px-6 pb-6 text-sm text-red-700">{(error as Error).message}</p>}
        {!isLoading && !error && rows.length === 0 && (
          <p className="px-6 pb-6 text-sm text-muted-foreground">Belum ada pembayaran.</p>
        )}
        {rows.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Waktu</TableHead><TableHead>No. Kwitansi</TableHead><TableHead>Cara</TableHead>
                <TableHead>Petugas</TableHead><TableHead className="text-right">Cucian</TableHead>
                <TableHead className="text-right">Tagihan</TableHead><TableHead className="text-right">Wadiah</TableHead>
                <TableHead className="text-right">Dibayar</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="whitespace-nowrap text-xs">
                    {new Date(p.paid_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })}
                  </TableCell>
                  <TableCell className="text-xs">{p.receipt_number}</TableCell>
                  <TableCell>{laundryMethodLabel(p.method)}</TableCell>
                  <TableCell>{p.petugas_nama}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.order_count}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatRupiah(p.total_bill)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatRupiah(p.wadiah_used)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatRupiah(p.amount_due)}</TableCell>
                  <TableCell>
                    <Button size="sm" variant="ghost" onClick={() => onKwitansi(p.id)}>
                      <Printer className="mr-1 h-4 w-4" />Kwitansi
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
