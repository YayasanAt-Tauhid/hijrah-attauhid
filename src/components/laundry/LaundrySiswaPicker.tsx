import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { laundryCariSiswa, type SiswaLaundry } from "@/server/laundry";

interface Props {
  value: SiswaLaundry | null;
  onChange: (siswa: SiswaLaundry | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

/** Cari siswa aktif untuk modul Laundry (nama atau NIS, minimal 2 huruf). */
export function LaundrySiswaPicker({ value, onChange, placeholder = "Cari nama atau NIS siswa...", autoFocus }: Props) {
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const { data, isFetching } = useQuery({
    queryKey: ["laundry_cari_siswa", debounced],
    enabled: !value && debounced.length >= 2,
    queryFn: async () => (await laundryCariSiswa({ data: { search: debounced } })).items,
  });

  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{value.nama}</span>
          <span className="text-muted-foreground"> · {value.nis || "-"}{value.kelas ? ` · ${value.kelas}` : ""}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" aria-label="Ganti siswa" onClick={() => { onChange(null); setText(""); }}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="relative">
      {isFetching
        ? <Loader2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        : <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
      <Input autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="pl-9" />
      {debounced.length >= 2 && data && (
        <div className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover shadow-lg">
          {data.length === 0 ? (
            <p className="px-3 py-4 text-center text-sm text-muted-foreground">Siswa tidak ditemukan.</p>
          ) : data.map((s) => (
            <button key={s.id} type="button" onClick={() => onChange(s)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent">
              <span className="truncate">{s.nama}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{s.kelas ?? "-"} · {s.nis ?? "-"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
