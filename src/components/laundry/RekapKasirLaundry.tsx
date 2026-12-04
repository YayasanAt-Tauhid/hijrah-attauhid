import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CetakKwitansiLaundryDialog, type KwitansiLaundryTarget } from "@/components/laundry/CetakKwitansiLaundry";
import { formatRupiah, laundryErrorMessage, laundryMethodLabel } from "@/lib/laundry";
import { laundryCashierRecap } from "@/server/laundry";
import { Card, CardContent } from "@/components/ui/card";
import {
  JENIS_REKAP_LAUNDRY_LABEL, ringkasRekapKasirLaundry, type RekapKasirLaundryRow,
} from "@/lib/laundryRekapKasir";
import { periodeRekap, waktuCetak } from "@/lib/rekapKasirSummary";

const waktu = (ts: string) => new Date(ts).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jakarta" });

/** Ringkasan + daftar penerimaan kasir Laundry, dengan cetak ulang kwitansi per baris. */
export function RekapKasirLaundryIsi({ rows, semuaPetugas }: { rows: RekapKasirLaundryRow[]; semuaPetugas: boolean }) {
  const r = useMemo(() => ringkasRekapKasirLaundry(rows), [rows]);
  const [kwitansi, setKwitansi] = useState<KwitansiLaundryTarget | null>(null);
  const kotak = (label: string, nilai: string) => (
    <div className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-lg font-semibold tabular-nums">{nilai}</div></div>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kotak("Total uang masuk", formatRupiah(r.total_diterima))}
        {kotak("Pembayaran laundry", formatRupiah(r.pembayaran))}
        {kotak("Setoran Wadiah", formatRupiah(r.setoran_wadiah))}
        {kotak("Dibayar dari Wadiah (bukan uang masuk)", formatRupiah(r.wadiah_dipakai))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-semibold">Per cara bayar</p>
          <table className="w-full text-sm" aria-label="Rekap Laundry per cara bayar">
            <tbody>
              {r.per_cara.length === 0 && <tr><td className="py-1 text-muted-foreground">Belum ada uang masuk.</td></tr>}
              {r.per_cara.map((c) => (
                <tr key={c.method} className="border-b last:border-0">
                  <td className="py-1">{laundryMethodLabel(c.method)}</td>
                  <td className="py-1 text-right">{c.count}</td>
                  <td className="py-1 text-right tabular-nums">{formatRupiah(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {semuaPetugas && (
          <div>
            <p className="mb-2 text-sm font-semibold">Per petugas</p>
            <table className="w-full text-sm" aria-label="Rekap Laundry per petugas">
              <tbody>
                {r.per_petugas.map((p) => (
                  <tr key={p.nama} className="border-b last:border-0">
                    <td className="py-1">{p.nama}</td>
                    <td className="py-1 text-right">{p.count}</td>
                    <td className="py-1 text-right tabular-nums">{formatRupiah(p.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Waktu</TableHead><TableHead>No. Kwitansi</TableHead><TableHead>Siswa</TableHead><TableHead>Jenis</TableHead>
              <TableHead>Cara</TableHead><TableHead className="text-right">Uang masuk</TableHead><TableHead className="text-right">Wadiah</TableHead>
              {semuaPetugas && <TableHead>Petugas</TableHead>}<TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={semuaPetugas ? 9 : 8} className="text-center text-sm text-muted-foreground">Belum ada transaksi Laundry pada periode ini.</TableCell></TableRow>
            )}
            {rows.map((x) => (
              <TableRow key={`${x.jenis}-${x.id}`}>
                <TableCell className="whitespace-nowrap text-xs">{waktu(x.waktu)}</TableCell>
                <TableCell className="text-xs">{x.nomor}</TableCell>
                <TableCell>{x.siswa_nama}<div className="text-xs text-muted-foreground">{x.siswa_kelas ?? ""}</div></TableCell>
                <TableCell className={x.jenis === "batal_setoran" ? "text-red-700" : ""}>{JENIS_REKAP_LAUNDRY_LABEL[x.jenis]}</TableCell>
                <TableCell>{laundryMethodLabel(x.method)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatRupiah(x.diterima)}</TableCell>
                <TableCell className="text-right tabular-nums">{x.wadiah_dipakai ? formatRupiah(x.wadiah_dipakai) : "-"}</TableCell>
                {semuaPetugas && <TableCell className="text-xs">{x.petugas_nama}</TableCell>}
                <TableCell>
                  {x.jenis !== "batal_setoran" && (
                    <Button size="sm" variant="ghost" onClick={() => setKwitansi({ jenis: x.jenis === "setoran" ? "setoran" : "pembayaran", id: x.id })}>
                      <Printer className="mr-1 h-4 w-4" />Kwitansi
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <CetakKwitansiLaundryDialog target={kwitansi} onClose={() => setKwitansi(null)} />
    </div>
  );
}

const angka = (n: number) => new Intl.NumberFormat("id-ID").format(n);

/** Laporan rekap kasir Laundry versi cetak/PDF (gaya .rekap-kasir-print, A4 landscape). */
export function CetakRekapKasirLaundry({ rows, dari, sampai, petugasLabel, semuaPetugas, onReady }: {
  rows: RekapKasirLaundryRow[]; dari: string; sampai: string; petugasLabel: string; semuaPetugas: boolean; onReady?: () => void;
}) {
  const r = useMemo(() => ringkasRekapKasirLaundry(rows), [rows]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div id="rekap-kasir-print" className="rekap-kasir-print hidden print:!block">
      <div className="rekap-kop">
        <img src="/branding/yayasan-at-tauhid.png" alt="Logo Yayasan At-Tauhid" onLoad={onReady} onError={onReady} />
        <div>
          <p className="rekap-kop-yayasan">YAYASAN AT-TAUHID AL ISLAMY BANGKA BELITUNG</p>
          <p className="rekap-kop-judul">LAPORAN REKAPITULASI PENERIMAAN KASIR LAUNDRY</p>
          <p>Petugas : {petugasLabel}<span className="rekap-kop-sep">·</span>Periode : {periodeRekap(dari, sampai)}</p>
          <p className="rekap-kop-cetak">Dicetak : {waktuCetak(new Date())}</p>
        </div>
      </div>
      <div className="rekap-grid">
        <div>
          <p className="rekap-section">A. Rekap per Cara Bayar</p>
          <table>
            <thead><tr><th>Cara bayar</th><th>Transaksi</th><th>Jumlah (Rp)</th></tr></thead>
            <tbody>
              {r.per_cara.map((c) => <tr key={c.method}><td>{laundryMethodLabel(c.method)}</td><td className="center">{c.count}</td><td className="num">{angka(c.total)}</td></tr>)}
              <tr className="total"><td>Total uang masuk</td><td className="center">{r.per_cara.reduce((s, c) => s + c.count, 0)}</td><td className="num">{angka(r.total_diterima)}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <p className="rekap-section">B. Ringkasan</p>
          <table>
            <tbody>
              <tr><td>Pembayaran laundry</td><td className="num">{angka(r.pembayaran)}</td></tr>
              <tr><td>Setoran Saldo Wadiah (bersih)</td><td className="num">{angka(r.setoran_wadiah)}</td></tr>
              <tr><td>Dibayar dari Saldo Wadiah (bukan uang masuk)</td><td className="num">{angka(r.wadiah_dipakai)}</td></tr>
            </tbody>
          </table>
          {semuaPetugas && (
            <>
              <p className="rekap-section">C. Rekap per Petugas</p>
              <table>
                <thead><tr><th>Petugas</th><th>Transaksi</th><th>Jumlah (Rp)</th></tr></thead>
                <tbody>{r.per_petugas.map((p) => <tr key={p.nama}><td>{p.nama}</td><td className="center">{p.count}</td><td className="num">{angka(p.total)}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </div>
      </div>
      <p className="rekap-section">Rincian Transaksi</p>
      <table>
        <thead><tr><th>No</th><th>Waktu</th><th>No. Kwitansi</th><th>Siswa</th><th>Kelas</th><th>Jenis</th><th>Cara</th><th>Uang masuk</th><th>Wadiah</th>{semuaPetugas && <th>Petugas</th>}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={semuaPetugas ? 10 : 9} className="center">Tidak ada transaksi pada periode ini</td></tr>}
          {rows.map((x, i) => (
            <tr key={`${x.jenis}-${x.id}`}>
              <td className="center">{i + 1}</td><td>{waktu(x.waktu)}</td><td>{x.nomor}</td><td>{x.siswa_nama}</td><td>{x.siswa_kelas ?? "-"}</td>
              <td>{JENIS_REKAP_LAUNDRY_LABEL[x.jenis]}</td><td>{laundryMethodLabel(x.method)}</td>
              <td className="num">{angka(x.diterima)}</td><td className="num">{x.wadiah_dipakai ? angka(x.wadiah_dipakai) : "-"}</td>
              {semuaPetugas && <td>{x.petugas_nama}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rekap-ttd">
        <div><p>Petugas Kasir,</p><div className="rekap-ttd-ruang" /><p>(................................)</p></div>
        <div />
        <div><p>Bendahara,</p><div className="rekap-ttd-ruang" /><p>(................................)</p></div>
      </div>
    </div>,
    document.body,
  );
}


/**
 * Bagian Laundry di Rekap Kasir keuangan: periode dan pilihan petugas sama dengan
 * rekap keuangan, tetapi dihitung terpisah karena bukunya berbeda (Mart ICT).
 */
export function BagianLaundryRekapKasir({ dari, sampai, petugas }: { dari: string; sampai: string; petugas: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["laundry_cashier_recap", dari, sampai, petugas],
    enabled: !!dari && !!sampai && dari <= sampai,
    retry: false,
    queryFn: () => laundryCashierRecap({ data: { from: dari, to: sampai, petugas } }),
  });
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="font-semibold">Laundry (unit usaha Mart ICT)</p>
            <p className="text-xs text-muted-foreground">Dihitung terpisah dari penerimaan sekolah di atas.</p>
          </div>
          <Link to="/laundry/rekap-kasir" className="text-sm text-primary underline-offset-4 hover:underline">Buka Rekap Kasir Laundry</Link>
        </div>
        {error ? (
          <p className="text-sm text-muted-foreground">{laundryErrorMessage(error)}</p>
        ) : isLoading || !data ? (
          <p className="text-sm text-muted-foreground">Memuat…</p>
        ) : (
          <RekapKasirLaundryIsi rows={data.rows} semuaPetugas={data.mode === "semua"} />
        )}
      </CardContent>
    </Card>
  );
}
