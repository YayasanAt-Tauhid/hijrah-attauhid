import { useCallback, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CetakRekapKasirLaundry, RekapKasirLaundryIsi } from "@/components/laundry/RekapKasirLaundry";
import { laundryErrorMessage } from "@/lib/laundry";
import { laundryCashierRecap } from "@/server/laundry";

const hariIniWib = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export default function LaundryRekapKasir() {
  const [dari, setDari] = useState(hariIniWib());
  const [sampai, setSampai] = useState(hariIniWib());
  const [petugas, setPetugas] = useState("saya");
  const [mencetak, setMencetak] = useState(false);
  const sudah = useRef(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["laundry_cashier_recap", dari, sampai, petugas],
    enabled: !!dari && !!sampai && dari <= sampai,
    queryFn: () => laundryCashierRecap({ data: { from: dari, to: sampai, petugas } }),
  });
  const semua = data?.mode === "semua";
  const petugasLabel = semua ? "Semua petugas"
    : petugas === "saya" ? "Saya"
      : data?.petugas_opsi.find((o) => o.id === petugas)?.nama ?? "Petugas terpilih";

  const cetak = useCallback(() => {
    if (sudah.current) return;
    sudah.current = true;
    window.print();
    setMencetak(false);
  }, []);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Rekap Kasir Laundry</h1>
          <p className="text-muted-foreground">Uang masuk dari pembayaran laundry dan setoran Saldo Wadiah, per petugas dan per tanggal.</p>
        </div>
        <Button variant="outline" disabled={!data || isLoading} onClick={() => { sudah.current = false; setMencetak(true); }}>
          <Printer className="mr-2 h-4 w-4" />Cetak rekap
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div className="space-y-1"><Label htmlFor="rk-dari">Dari</Label><Input id="rk-dari" type="date" value={dari} onChange={(e) => setDari(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="rk-sampai">Sampai</Label><Input id="rk-sampai" type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} /></div>
          {data?.boleh_lihat_semua && (
            <div className="min-w-[200px] space-y-1">
              <Label>Petugas</Label>
              <Select value={petugas} onValueChange={setPetugas}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="semua">Semua petugas</SelectItem>
                  <SelectItem value="saya">Saya</SelectItem>
                  {data.petugas_opsi.map((o) => <SelectItem key={o.id} value={o.id}>{o.nama}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </CardContent>
      </Card>

      {error && <p className="text-sm text-destructive">{laundryErrorMessage(error)}</p>}
      {isLoading ? <p className="text-sm text-muted-foreground">Memuat…</p> : data && (
        <RekapKasirLaundryIsi rows={data.rows} semuaPetugas={semua} />
      )}
      {mencetak && data && (
        <CetakRekapKasirLaundry rows={data.rows} dari={dari} sampai={sampai} petugasLabel={petugasLabel} semuaPetugas={semua} onReady={cetak} />
      )}
    </div>
  );
}
