import type { ReactNode } from "react";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Loader2, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useJurnalDetailByNomor } from "@/hooks/useJurnal";
import { formatRupiah } from "@/hooks/useKeuangan";
import { isJurnalOtomatis } from "@/lib/jurnalExport";
import { getErrorMessage } from "@/lib/errorMessage";
import { printJurnal } from "@/lib/jurnalPrint";

export const PenginputCell = ({ nama, referensi }: { nama?: string | null; referensi?: string | null }) => {
  if (nama) return <>{nama}</>;
  if (isJurnalOtomatis(referensi)) {
    return (
      <Badge variant="outline" className="bg-info/15 text-info border-info/30">
        Otomatis (Online Payment)
      </Badge>
    );
  }
  return <>-</>;
};

// Isi "Detail Jurnal": kepala jurnal, semua baris akun, total, dan tombol aksi dari pemanggil.
export function JurnalDetailIsi({ jurnal, aksi }: { jurnal: any; aksi?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div><span className="text-muted-foreground">Nomor:</span> <span className="font-medium">{jurnal.nomor}</span></div>
        <div><span className="text-muted-foreground">Tanggal:</span> <span className="font-medium">{format(new Date(jurnal.tanggal), "d MMMM yyyy", { locale: idLocale })}</span></div>
        <div><span className="text-muted-foreground">Status:</span> <Badge variant="outline" className={jurnal.status === "posted" ? "bg-success/15 text-success border-success/30" : "bg-warning/15 text-warning border-warning/30"}>{jurnal.status === "posted" ? "Posted" : "Draft"}</Badge></div>
        <div><span className="text-muted-foreground">Lembaga:</span> <span className="font-medium">{jurnal.departemen?.kode || "-"}</span></div>
        <div><span className="text-muted-foreground">Diinput Oleh:</span> <span className="font-medium"><PenginputCell nama={jurnal.penginput?.nama} referensi={jurnal.referensi} /></span></div>
      </div>
      <div><span className="text-muted-foreground text-sm">Keterangan:</span> <p className="font-medium">{jurnal.keterangan}</p></div>
      <div className="border rounded-md overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="p-2 text-left">Akun</th>
              <th className="p-2 text-left">Keterangan</th>
              <th className="p-2 text-right">Debit</th>
              <th className="p-2 text-right">Kredit</th>
            </tr>
          </thead>
          <tbody>
            {jurnal.details?.map((d: any, i: number) => (
              <tr key={i} className="border-t">
                <td className="p-2">{d.akun_rekening?.kode} - {d.akun_rekening?.nama}</td>
                <td className="p-2">{d.keterangan || "-"}</td>
                <td className="p-2 text-right">{Number(d.debit) > 0 ? formatRupiah(Number(d.debit)) : "-"}</td>
                <td className="p-2 text-right">{Number(d.kredit) > 0 ? formatRupiah(Number(d.kredit)) : "-"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t bg-muted/30 font-semibold">
            <tr>
              <td colSpan={2} className="p-2 text-right">Total</td>
              <td className="p-2 text-right">{formatRupiah(Number(jurnal.total_debit) || 0)}</td>
              <td className="p-2 text-right">{formatRupiah(Number(jurnal.total_kredit) || 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {aksi ? <div className="flex gap-2">{aksi}</div> : null}
    </div>
  );
}

export function TombolPrintJurnal({ jurnal }: { jurnal: any }) {
  return (
    <Button variant="outline" onClick={() => printJurnal(jurnal)}>
      <Printer className="h-4 w-4 mr-2" />Print
    </Button>
  );
}

// Nomor jurnal yang bisa diklik di tabel rincian (mis. Buku Besar).
export function JurnalNomorTombol({ nomor, tipe, onLihat }: { nomor: string; tipe?: string; onLihat: (nomor: string) => void }) {
  return (
    <>
      <button
        type="button"
        className="whitespace-nowrap font-medium text-primary underline-offset-2 hover:underline"
        title="Lihat detail jurnal"
        onClick={() => onLihat(nomor)}
      >
        {nomor}
      </button>
      {tipe && tipe !== "normal" ? <span className="ml-1 text-xs text-muted-foreground">({tipe})</span> : null}
    </>
  );
}

// Popup Detail Jurnal read-only, dimuat dari nomor jurnal. nomor null = tertutup.
export function JurnalDetailDialog({ nomor, onClose }: { nomor: string | null; onClose: () => void }) {
  const { data, isLoading, isError, error } = useJurnalDetailByNomor(nomor);
  return (
    <Dialog open={!!nomor} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>Detail Jurnal</DialogTitle></DialogHeader>
        {isLoading ? (
          <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat jurnal...
          </p>
        ) : isError ? (
          <p className="py-4 text-sm text-destructive">Gagal memuat jurnal: {getErrorMessage(error)}</p>
        ) : data ? (
          <JurnalDetailIsi jurnal={data} aksi={<TombolPrintJurnal jurnal={data} />} />
        ) : data === null ? (
          <p className="py-4 text-sm text-muted-foreground">Jurnal {nomor} tidak ditemukan.</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
