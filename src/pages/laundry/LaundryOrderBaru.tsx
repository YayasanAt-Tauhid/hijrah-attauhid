import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { LaundrySiswaPicker } from "@/components/laundry/LaundrySiswaPicker";
import { useLaundryPartners, useLaundryPrices, useLaundrySettings } from "@/hooks/useLaundry";
import { estimateOrder, formatRupiah, laundryErrorMessage } from "@/lib/laundry";
import type { SiswaLaundry } from "@/server/laundry";

interface Baris {
  key: number;
  siswa: SiswaLaundry | null;
  category: string;
  qty: string;
  notes: string;
}

const hariIni = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

let nextKey = 1;
const barisBaru = (category = "kiloan"): Baris => ({ key: nextKey++, siswa: null, category, qty: "", notes: "" });

/** Input order: satu atau banyak siswa sekaligus untuk satu mitra dan satu tanggal. */
export default function LaundryOrderBaru() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: prices } = useLaundryPrices();
  const { data: partners } = useLaundryPartners();
  const { data: settings } = useLaundrySettings();
  const [tanggal, setTanggal] = useState(hariIni());
  const [partnerId, setPartnerId] = useState("");
  const [rows, setRows] = useState<Baris[]>([barisBaru()]);
  const [saving, setSaving] = useState(false);

  const activePrices = (prices ?? []).filter((p) => p.is_active);
  const activePartners = (partners ?? []).filter((p) => p.is_active);

  const ubah = (key: number, patch: Partial<Baris>) => {
    setRows((prev) => {
      const next = prev.map((r) => (r.key === key ? { ...r, ...patch } : r));
      // Baris kosong baru muncul otomatis setelah siswa di baris terakhir dipilih.
      const last = next[next.length - 1];
      if (patch.siswa && last.key === key) next.push(barisBaru(last.category));
      return next;
    });
  };

  const hitung = (r: Baris) => {
    const price = activePrices.find((p) => p.category === r.category);
    const qty = Number(r.qty.replace(",", "."));
    if (!price || !settings) return null;
    return estimateOrder(price, qty, settings);
  };

  const terisi = rows.filter((r) => r.siswa);
  const valid = terisi.length > 0 && terisi.every((r) => hitung(r) !== null) && !!partnerId && !!tanggal;
  const total = terisi.reduce((s, r) => s + (hitung(r)?.total ?? 0), 0);

  const simpan = async () => {
    if (!valid) return;
    setSaving(true);
    const payload = terisi.map((r) => {
      const unit = activePrices.find((p) => p.category === r.category)?.unit_name;
      const qty = Number(r.qty.replace(",", "."));
      return {
        student_id: r.siswa!.id,
        partner_id: partnerId,
        category: r.category,
        weight_kg: unit === "kg" ? qty : null,
        item_count: unit === "kg" ? null : Math.round(qty),
        laundry_date: tanggal,
        notes: r.notes.trim() || null,
      };
    });
    const { error } = await supabase.from("laundry_orders").insert(payload);
    setSaving(false);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success(`${payload.length} order tersimpan dan dikirim ke mitra`);
    void qc.invalidateQueries({ queryKey: ["laundry_orders"] });
    navigate({ to: "/laundry" });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Order Laundry Baru</h1>
        <p className="text-sm text-muted-foreground">
          Satu order per siswa per jenis cucian. Harga dihitung otomatis; order dikirim ke mitra untuk disetujui.
        </p>
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="tgl">Tanggal laundry</Label>
            <Input id="tgl" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Mitra laundry</Label>
            <Select value={partnerId} onValueChange={setPartnerId}>
              <SelectTrigger><SelectValue placeholder="Pilih mitra" /></SelectTrigger>
              <SelectContent>
                {activePartners.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Cucian siswa</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {rows.map((r, i) => {
            const unit = activePrices.find((p) => p.category === r.category)?.unit_name ?? "pcs";
            const est = r.siswa ? hitung(r) : null;
            return (
              <div key={r.key} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[2fr_1fr_1fr_1.5fr_auto] md:items-end">
                <div className="space-y-1">
                  <Label className="text-xs">Siswa {i + 1}</Label>
                  <LaundrySiswaPicker value={r.siswa} onChange={(s) => ubah(r.key, { siswa: s })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Jenis</Label>
                  <Select value={r.category} onValueChange={(v) => ubah(r.key, { category: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {activePrices.map((p) => (
                        <SelectItem key={p.category} value={p.category}>{p.label} ({formatRupiah(p.price_per_unit)}/{p.unit_name})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{unit === "kg" ? "Berat (kg)" : "Jumlah (pcs)"}</Label>
                  <Input inputMode="decimal" value={r.qty} placeholder={unit === "kg" ? "mis. 2,5" : "mis. 1"}
                    onChange={(e) => ubah(r.key, { qty: e.target.value.replace(/[^0-9.,]/g, "") })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Catatan</Label>
                  <Input value={r.notes} onChange={(e) => ubah(r.key, { notes: e.target.value })} placeholder="opsional" />
                </div>
                <div className="flex items-center gap-2 md:pb-1">
                  <span className="min-w-20 text-right text-sm tabular-nums">{est ? formatRupiah(est.total) : ""}</span>
                  {rows.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Hapus baris ${i + 1}`}
                      onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" onClick={() => setRows([...rows, barisBaru(rows[rows.length - 1]?.category)])}>
            <Plus className="mr-2 h-4 w-4" />Tambah baris
          </Button>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm">{terisi.length} order · <span className="font-semibold">{formatRupiah(total)}</span></span>
        <Button variant="outline" onClick={() => navigate({ to: "/laundry" })}>Batal</Button>
        <Button disabled={!valid || saving} onClick={simpan}>{saving ? "Menyimpan…" : "Simpan order"}</Button>
      </div>
    </div>
  );
}
