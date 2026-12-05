import { cn } from "@/lib/utils";
import { inisialNama, labelKelas } from "@/lib/portalAnak";

export interface AnakPilihan {
  id: string;
  nama: string;
  /** Nama kelas aktif (mis. "7A"); ditampilkan di samping nama bila ada. */
  kelas?: string | null;
}

interface AnakChipsProps {
  anak: AnakPilihan[];
  selectedId: string;
  onSelect: (id: string) => void;
}

// Pemilih anak berupa chip. Hanya muncul bila ada lebih dari satu anak;
// untuk satu anak, pakai AnakInfo.
export function AnakChips({ anak, selectedId, onSelect }: AnakChipsProps) {
  if (anak.length < 2) return null;
  return (
    <div role="group" aria-label="Pilih anak" className="flex flex-wrap gap-2">
      {anak.map((item) => {
        const aktif = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={aktif}
            onClick={() => onSelect(item.id)}
            title={item.kelas ? `${item.nama} · ${item.kelas}` : item.nama}
            className={cn(
              "flex min-h-11 max-w-full items-center gap-2 rounded-full border py-0 pl-1.5 pr-3.5 text-sm font-bold transition-colors",
              aktif
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold",
                aktif ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-900",
              )}
            >
              {inisialNama(item.nama)}
            </span>
            <span className="max-w-[10rem] truncate">{item.nama}</span>
            {item.kelas && (
              <span className={cn("shrink-0 font-semibold", aktif ? "text-white/85" : "text-muted-foreground")}>
                · {item.kelas}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// Penanda anak saat akun hanya punya satu anak (tidak perlu memilih).
export function AnakInfo({ nama, kelas }: { nama: string; kelas?: string | null }) {
  const label = labelKelas(kelas);
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm">
      <span
        aria-hidden="true"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-700 text-[15px] font-bold text-white"
      >
        {inisialNama(nama)}
      </span>
      <p className="min-w-0 break-words text-base font-bold leading-normal">
        {nama}
        {label && (
          <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-emerald-100 px-2.5 align-[1px] text-xs font-semibold leading-normal text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {label}
          </span>
        )}
      </p>
    </div>
  );
}
