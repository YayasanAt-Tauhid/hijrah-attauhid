import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { terbilang } from "@/hooks/useKeuangan";
import { YAYASAN_PRINT_LOGO_URL } from "@/lib/branding";
import type { ReceiptPrintOrientation } from "@/components/shared/ReceiptOrientationSelect";

export interface PrintTagihanItem {
  id: string;
  jenisNama: string;
  periodeLabel?: string;
  nominal: number;
  terbayar?: number;
  sisa: number;
  status: string;
  jatuhTempo?: string | null;
  siswa: { nama: string; nis?: string; nisn?: string };
}

interface PrintTagihanProps {
  tagihan: PrintTagihanItem | PrintTagihanItem[];
  kelasNama: string;
  lembagaNama: string;
  /** Sama dengan kwitansi: continuous form 9,5 × 5,5 inci, landscape bawaan. */
  orientation?: ReceiptPrintOrientation;
}

function formatAngka(value: number) {
  return new Intl.NumberFormat("id-ID").format(value);
}

function statusLabel(status: string, jatuhTempo?: string | null) {
  if (status === "sebagian") return "DIBAYAR SEBAGIAN";
  if (status === "lunas") return "LUNAS";
  if (jatuhTempo) {
    const due = new Date(jatuhTempo + "T00:00:00");
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    if (due.getTime() > now.getTime()) return "BELUM JATUH TEMPO";
    return "SUDAH JATUH TEMPO";
  }
  return status === "terjadwal" ? "BELUM JATUH TEMPO" : "BELUM DIBAYAR";
}

function formatJatuhTempo(value?: string | null) {
  if (!value) return "-";
  return format(new Date(value + "T00:00:00"), "dd MMM yyyy", { locale: idLocale });
}

export function PrintTagihan({ tagihan, kelasNama, lembagaNama, orientation = "landscape" }: PrintTagihanProps) {
  const { data: sekolah } = useQuery({
    queryKey: ["sekolah_info"],
    queryFn: async () => {
      const { data } = await supabase.from("sekolah").select("*").limit(1).maybeSingle();
      return data;
    },
  });

  const items = Array.isArray(tagihan) ? tagihan : [tagihan];
  const first = items[0];
  if (!first || typeof document === "undefined") return null;

  const tanggalCetak = new Date();
  const refPendek = first.id.replace(/-/g, "").slice(0, 10).toUpperCase();
  const nomorTagihan = `TG-${format(tanggalCetak, "yyyyMMdd")}-${refPendek}`;
  const identitas = [first.siswa.nis, first.siswa.nisn].filter(Boolean).join(" / ") || "-";
  const totalSisa = items.reduce((sum, item) => sum + Math.max(Number(item.sisa || 0), 0), 0);
  const kontakSekolah = [
    sekolah?.alamat,
    sekolah?.telepon ? `Telp: ${sekolah.telepon}` : "",
    sekolah?.email,
  ]
    .filter(Boolean)
    .join(" · ");
  const kelasLembaga = [kelasNama, lembagaNama].filter(Boolean).join(" · ") || "-";
  const isPortrait = orientation === "portrait";

  return createPortal(
    <div
      id="kuitansi-print"
      data-print-orientation={orientation}
      style={{ fontFamily: '"Times New Roman", Times, serif' }}
      className={`hidden print:!block receipt-compact bg-white text-black mx-auto w-full p-5 print:p-0 text-[12pt] leading-[1.15] ${isPortrait ? "max-w-[120mm]" : "max-w-[201mm]"}`}
    >
      <div className={`flex items-start justify-between border-b-2 border-black pb-1 gap-2 ${isPortrait ? "flex-col" : ""}`}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <img
            src={YAYASAN_PRINT_LOGO_URL}
            alt="Logo Yayasan At-Tauhid"
            className="h-[56px] w-[44px] shrink-0 object-contain"
          />
          <div className="min-w-0">
            <h1 className="text-[15pt] font-extrabold uppercase tracking-tight">
              YAYASAN AT-TAUHID AL ISLAMY BANGKA BELITUNG
            </h1>
            {kontakSekolah && <p className="mt-0.5 text-[10pt] leading-[1.15]">{kontakSekolah}</p>}
          </div>
        </div>
        <div className={`shrink-0 border-y-2 border-black px-2 py-0.5 text-center ${isPortrait ? "w-full" : ""}`}>
          <div className="text-[12.5pt] font-extrabold tracking-wide">TAGIHAN SISWA</div>
          <div className="text-[10pt] font-bold tracking-wide">{nomorTagihan}</div>
        </div>
      </div>

      <table className="mt-1 w-full table-fixed text-[11.5pt]">
        <tbody>
          <tr>
            <td className={`${isPortrait ? "w-[86px]" : "w-[128px]"} py-0.5 align-top`}>Nama Siswa</td>
            <td className="py-0.5 align-top font-semibold">{first.siswa.nama}</td>
            <td className={`${isPortrait ? "w-[70px]" : "w-[92px]"} py-0.5 align-top`}>Tgl. Cetak</td>
            <td className={`${isPortrait ? "w-[100px]" : "w-[132px]"} py-0.5 align-top`}>
              {format(tanggalCetak, "dd MMM yyyy", { locale: idLocale })}
            </td>
          </tr>
          <tr>
            <td className="py-0.5 align-top">NIS / NISN</td>
            <td className="py-0.5 align-top">{identitas}</td>
            <td className="py-0.5 align-top">Jumlah</td>
            <td className="py-0.5 align-top">{items.length} tagihan</td>
          </tr>
          <tr>
            <td className="py-0.5 align-top">Kelas / Lembaga</td>
            <td className="py-0.5 align-top" colSpan={3}>{kelasLembaga}</td>
          </tr>
        </tbody>
      </table>

      <div className="my-1 border-y border-black py-0.5 text-[11.5pt] font-bold">
        Dengan rincian tagihan sebagai berikut:
      </div>

      <table className="w-full text-[11pt]">
        <thead>
          <tr>
            <th className="w-[28px] py-0.5 text-left">No.</th>
            <th className="py-0.5 text-left">Rincian</th>
            <th className={`${isPortrait ? "w-[72px]" : "w-[100px]"} py-0.5 text-left`}>{isPortrait ? "J. Tempo" : "Jatuh Tempo"}</th>
            <th className={`${isPortrait ? "w-[70px]" : "w-[150px]"} py-0.5 text-left`}>Status</th>
            <th className={`${isPortrait ? "w-[88px]" : "w-[115px]"} py-0.5 text-right`}>Sisa</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const terbayar = Math.max(Number(item.terbayar || 0), 0);
            const label = statusLabel(item.status, item.jatuhTempo);
            return (
              <tr key={item.id}>
                <td className="py-0.5 align-top">{index + 1}.</td>
                <td className="py-0.5 pr-3 align-top">
                  <div className="font-semibold">
                    {item.jenisNama}
                    {item.periodeLabel ? ` ( ${item.periodeLabel.toUpperCase()} )` : ""}
                  </div>
                  {terbayar > 0 && (
                    <div className="text-[10pt]">
                      Tagihan Rp {formatAngka(item.nominal)} · Sudah dibayar Rp {formatAngka(terbayar)}
                    </div>
                  )}
                </td>
                <td className={`py-0.5 align-top ${isPortrait ? "" : "whitespace-nowrap"}`}>{formatJatuhTempo(item.jatuhTempo)}</td>
                <td className={`py-0.5 align-top text-[9.5pt] font-semibold ${isPortrait ? "" : "whitespace-nowrap"}`}>{label}</td>
                <td className="py-0.5 text-right align-top">
                  Rp {formatAngka(Math.max(Number(item.sisa || 0), 0))}
                </td>
              </tr>
            );
          })}
          <tr className="border-t-2 border-black font-extrabold">
            <td className="py-0.5 text-right" colSpan={4}>TOTAL SISA TAGIHAN</td>
            <td className="py-0.5 text-right">Rp {formatAngka(totalSisa)}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-0.5 text-[10.5pt]">
        <span className="font-semibold">Terbilang:</span>{" "}
        <span className="italic">{terbilang(totalSisa)}</span>
      </div>

      <div className="receipt-footer mt-1.5 grid grid-cols-[2.3fr_1fr] items-start gap-4">
        <div className="text-[9.5pt] leading-[1.15]">
          <p className="italic">
            Dokumen ini merupakan tagihan yang dihasilkan sistem dan tidak memerlukan tanda tangan petugas.
          </p>
          <p className="mt-0.5 font-medium">Powered by Hijrah At-Tauhid</p>
        </div>

        <div className="text-right text-[10pt] leading-[1.15]">
          <p>{items.length === 1 ? "1 tagihan" : `${items.length} tagihan`} dalam satu dokumen</p>
          <p>Total sisa: Rp {formatAngka(totalSisa)}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
