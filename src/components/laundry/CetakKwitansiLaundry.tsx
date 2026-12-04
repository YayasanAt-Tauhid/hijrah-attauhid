import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PrintKuitansiGabungan } from "@/components/shared/PrintKuitansiGabungan";
import { ReceiptOrientationSelect, type ReceiptPrintOrientation } from "@/components/shared/ReceiptOrientationSelect";
import { LaundryReceiptView } from "@/components/laundry/LaundryReceiptView";
import { categoryLabel, useLaundryPrices } from "@/hooks/useLaundry";
import { formatRupiah, laundryMethodLabel } from "@/lib/laundry";
import { kwitansiPembayaranLaundry, kwitansiSetoranWadiah } from "@/lib/laundryKwitansi";
import { laundryDepositReceipt, laundryReceipt } from "@/server/laundry";

export type KwitansiLaundryTarget = { jenis: "pembayaran" | "setoran"; id: string };

const LEMBAGA = "Laundry At-Tauhid";

/**
 * Pratinjau dan cetak kwitansi Laundry (format kwitansi keuangan, kertas 241x140mm).
 * Dipakai setelah transaksi di kasir dan untuk cetak ulang dari riwayat/rekap.
 */
export function CetakKwitansiLaundryDialog({ target, onClose }: { target: KwitansiLaundryTarget | null; onClose: () => void }) {
  const { data: prices } = useLaundryPrices();
  const [orientation, setOrientation] = useState<ReceiptPrintOrientation>("landscape");
  const pembayaran = useQuery({
    queryKey: ["laundry_receipt", target?.id],
    enabled: target?.jenis === "pembayaran",
    queryFn: () => laundryReceipt({ data: { paymentId: target!.id } }),
  });
  const setoran = useQuery({
    queryKey: ["laundry_deposit_receipt", target?.id],
    enabled: target?.jenis === "setoran",
    queryFn: () => laundryDepositReceipt({ data: { transactionId: target!.id } }),
  });
  const q = target?.jenis === "setoran" ? setoran : pembayaran;
  const label = (c: string) => categoryLabel(prices, c);

  let cetak: ReactNode = null;
  if (target?.jenis === "pembayaran" && pembayaran.data) {
    const r = pembayaran.data;
    const isi = kwitansiPembayaranLaundry({ payment: r.payment, orders: r.orders, categoryLabel: label });
    cetak = (
      <PrintKuitansiGabungan
        nomorBukti={r.payment.receipt_number}
        items={isi.items}
        keterangan={isi.keterangan}
        tanggalBayar={r.payment.paid_at}
        siswa={{ nama: r.siswa?.nama ?? "-", nis: r.siswa?.nis ?? undefined }}
        kelasNama={r.siswa?.kelas ?? "-"}
        lembagaNama={LEMBAGA}
        petugasNama={r.cashierNama ?? (r.payment.channel === "midtrans" ? "Online (QRIS)" : "Portal orang tua")}
        metode={laundryMethodLabel(r.payment.method)}
        orientation={orientation}
      />
    );
  } else if (target?.jenis === "setoran" && setoran.data) {
    const d = setoran.data;
    const isi = kwitansiSetoranWadiah(d.tx);
    cetak = (
      <PrintKuitansiGabungan
        nomorBukti={d.nomor}
        items={isi.items}
        keterangan={isi.keterangan}
        tanggalBayar={d.tx.created_at}
        siswa={{ nama: d.siswa?.nama ?? "-", nis: d.siswa?.nis ?? undefined }}
        kelasNama={d.siswa?.kelas ?? "-"}
        lembagaNama={LEMBAGA}
        petugasNama={d.petugasNama ?? undefined}
        metode={laundryMethodLabel(d.tx.method)}
        orientation={orientation}
        receiptStatus={d.reversed ? "void" : "issued"}
      />
    );
  }

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{target?.jenis === "setoran" ? "Kwitansi setoran Wadiah" : "Kwitansi pembayaran laundry"}</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Gagal memuat kwitansi."}</p>
        ) : q.isLoading || !cetak ? (
          <p className="text-sm text-muted-foreground">Memuat…</p>
        ) : target?.jenis === "pembayaran" && pembayaran.data ? (
          <LaundryReceiptView receipt={pembayaran.data} prices={prices} />
        ) : setoran.data ? (
          <div className="space-y-1 text-sm">
            <div className="font-medium">{setoran.data.nomor}</div>
            <div>{setoran.data.siswa?.nama ?? "-"} {setoran.data.siswa?.kelas ? `· ${setoran.data.siswa.kelas}` : ""}</div>
            <div>Setoran {formatRupiah(setoran.data.tx.amount)} · {laundryMethodLabel(setoran.data.tx.method)}</div>
            {setoran.data.reversed && <div className="text-red-700">Setoran ini sudah dibatalkan.</div>}
          </div>
        ) : null}
        <ReceiptOrientationSelect value={orientation} onValueChange={setOrientation} id="laundry-kwitansi-orientasi" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Tutup</Button>
          <Button onClick={() => window.print()} disabled={!cetak}><Printer className="mr-2 h-4 w-4" />Cetak kwitansi</Button>
        </DialogFooter>
      </DialogContent>
      {cetak}
    </Dialog>
  );
}
