import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RupiahInput } from "@/components/shared/RupiahInput";
import { supabase } from "@/integrations/supabase/client";
import { LaundrySiswaPicker } from "@/components/laundry/LaundrySiswaPicker";
import { useLaundryPartners, useLaundryPrices, useLaundrySettings, type LaundryPrice } from "@/hooks/useLaundry";
import { laundryMitraUsers, laundryUnmappedStudents, type SiswaLaundry } from "@/server/laundry";
import { laundryErrorMessage } from "@/lib/laundry";

function TabHarga() {
  const qc = useQueryClient();
  const { data: prices } = useLaundryPrices();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const simpan = async (p: LaundryPrice, patch: Partial<LaundryPrice>) => {
    const { error } = await supabase.from("laundry_prices").update({ ...patch, updated_at: new Date().toISOString() }).eq("category", p.category);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success(`Harga ${p.label} disimpan`);
    void qc.invalidateQueries({ queryKey: ["laundry_prices"] });
  };
  return (
    <Card><CardContent className="p-0">
      <Table>
        <TableHeader><TableRow><TableHead>Jenis</TableHead><TableHead>Satuan</TableHead><TableHead>Harga</TableHead><TableHead>Aktif</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {(prices ?? []).map((p) => (
            <TableRow key={p.category}>
              <TableCell className="font-medium">{p.label}</TableCell>
              <TableCell>{p.unit_name}</TableCell>
              <TableCell className="w-48"><RupiahInput value={draft[p.category] ?? String(p.price_per_unit)} onChange={(v) => setDraft({ ...draft, [p.category]: v })} /></TableCell>
              <TableCell><Switch checked={p.is_active} onCheckedChange={(c) => simpan(p, { is_active: c })} /></TableCell>
              <TableCell>
                <Button size="sm" variant="outline" disabled={!draft[p.category] || Number(draft[p.category]) === p.price_per_unit || Number(draft[p.category]) <= 0}
                  onClick={() => simpan(p, { price_per_unit: Number(draft[p.category]) })}>Simpan</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="p-4 text-xs text-muted-foreground">Harga baru berlaku untuk order yang dibuat sesudahnya. Order lama tetap memakai harga saat dibuat.</p>
    </CardContent></Card>
  );
}

interface MitraForm { id?: string; name: string; phone: string; address: string; is_active: boolean; user_id: string }

function TabMitra() {
  const qc = useQueryClient();
  const { data: partners } = useLaundryPartners();
  const { data: users } = useQuery({ queryKey: ["laundry_mitra_users"], queryFn: () => laundryMitraUsers() });
  const [form, setForm] = useState<MitraForm | null>(null);
  const simpan = async () => {
    if (!form) return;
    const row = { name: form.name.trim(), phone: form.phone.trim() || null, address: form.address.trim() || null,
      is_active: form.is_active, user_id: form.user_id === "none" ? null : form.user_id || null };
    const { error } = form.id
      ? await supabase.from("laundry_partners").update(row).eq("id", form.id)
      : await supabase.from("laundry_partners").insert(row);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success("Mitra disimpan");
    setForm(null);
    void qc.invalidateQueries({ queryKey: ["laundry_partners"] });
  };
  const email = (id: string | null) => users?.find((u) => u.id === id)?.email ?? (id ? "(akun lain)" : "-");
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Mitra laundry</CardTitle>
        <Button size="sm" onClick={() => setForm({ name: "", phone: "", address: "", is_active: true, user_id: "none" })}>Tambah mitra</Button>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Telepon</TableHead><TableHead>Akun login</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {(partners ?? []).map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell>{p.phone ?? "-"}</TableCell>
                <TableCell className="text-xs">{email(p.user_id)}</TableCell>
                <TableCell>{p.is_active ? "Aktif" : "Nonaktif"}</TableCell>
                <TableCell><Button size="sm" variant="ghost" onClick={() => setForm({ id: p.id, name: p.name, phone: p.phone ?? "", address: p.address ?? "", is_active: p.is_active, user_id: p.user_id ?? "none" })}>Ubah</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="p-4 text-xs text-muted-foreground">Akun login mitra dibuat di Pengaturan → Manajemen Pengguna dengan peran "Mitra Laundry", lalu dihubungkan di sini.</p>
      </CardContent>
      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.id ? "Ubah mitra" : "Tambah mitra"}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1"><Label htmlFor="nm">Nama</Label><Input id="nm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="tl">Telepon</Label><Input id="tl" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="al">Alamat</Label><Input id="al" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <div className="space-y-1">
                <Label>Akun login mitra</Label>
                <Select value={form.user_id} onValueChange={(v) => setForm({ ...form, user_id: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Tanpa akun</SelectItem>
                    {(users ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.email ?? u.id}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2"><Switch checked={form.is_active} onCheckedChange={(c) => setForm({ ...form, is_active: c })} />Aktif</label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Batal</Button>
            <Button disabled={!form?.name.trim()} onClick={simpan}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function TabUmum() {
  const qc = useQueryClient();
  const { data: s } = useLaundrySettings();
  const [f, setF] = useState<Record<string, string | boolean>>({});
  useEffect(() => {
    if (s) setF({
      kiloan_yayasan_per_kg: String(s.kiloan_yayasan_per_kg),
      non_kiloan_yayasan_percent: String(s.non_kiloan_yayasan_percent),
      rounding_multiple: String(s.rounding_multiple),
      wadiah_enabled: s.wadiah_enabled,
      parent_online_payment_enabled: s.parent_online_payment_enabled,
      journal_start_date: s.journal_start_date ?? "",
    });
  }, [s]);
  if (!s) return null;
  const simpan = async () => {
    const persen = Number(f.non_kiloan_yayasan_percent);
    const { error } = await supabase.from("laundry_settings").update({
      kiloan_yayasan_per_kg: Number(f.kiloan_yayasan_per_kg),
      kiloan_vendor_per_kg: 0,
      non_kiloan_yayasan_percent: persen,
      non_kiloan_vendor_percent: 100 - persen,
      rounding_multiple: Number(f.rounding_multiple),
      wadiah_enabled: !!f.wadiah_enabled,
      parent_online_payment_enabled: !!f.parent_online_payment_enabled,
      journal_start_date: (f.journal_start_date as string) || null,
      updated_at: new Date().toISOString(),
    }).eq("id", 1);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success("Pengaturan disimpan");
    void qc.invalidateQueries({ queryKey: ["laundry_settings"] });
  };
  const angka = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/[^0-9.]/g, "") });
  return (
    <Card><CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="ky">Bagian yayasan kiloan (Rp per kg)</Label><Input id="ky" value={String(f.kiloan_yayasan_per_kg ?? "")} onChange={angka("kiloan_yayasan_per_kg")} />
        <p className="text-xs text-muted-foreground">Sisanya bagian mitra.</p></div>
      <div className="space-y-1"><Label htmlFor="np">Bagian yayasan non-kiloan (%)</Label><Input id="np" value={String(f.non_kiloan_yayasan_percent ?? "")} onChange={angka("non_kiloan_yayasan_percent")} /></div>
      <div className="space-y-1"><Label htmlFor="rm">Kelipatan pembulatan kasir (Rp)</Label><Input id="rm" value={String(f.rounding_multiple ?? "")} onChange={angka("rounding_multiple")} /></div>
      <div className="space-y-1"><Label htmlFor="js">Jurnal otomatis mulai tanggal</Label><Input id="js" type="date" value={String(f.journal_start_date ?? "")} onChange={(e) => setF({ ...f, journal_start_date: e.target.value })} />
        <p className="text-xs text-muted-foreground">Kosong = jurnal mati. Isi tanggal mulai aplikasi dipakai; sejak tanggal itu bendahara tidak lagi menjurnal laundry manual.</p></div>
      <label className="flex items-center gap-2 text-sm"><Switch checked={!!f.wadiah_enabled} onCheckedChange={(c) => setF({ ...f, wadiah_enabled: c })} />Saldo Wadiah aktif</label>
      <label className="flex items-center gap-2 text-sm"><Switch checked={!!f.parent_online_payment_enabled} onCheckedChange={(c) => setF({ ...f, parent_online_payment_enabled: c })} />Orang tua boleh bayar online (QRIS)</label>
      <div className="sm:col-span-2"><Button onClick={simpan}>Simpan pengaturan</Button></div>
    </CardContent></Card>
  );
}

function TabSiswaLama() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["laundry_unmapped"], queryFn: () => laundryUnmappedStudents() });
  const [target, setTarget] = useState<{ legacy_student_id: string; legacy_name: string } | null>(null);
  const [siswa, setSiswa] = useState<SiswaLaundry | null>(null);
  const simpan = async () => {
    if (!target || !siswa) return;
    const { data: r, error } = await supabase.rpc("laundry_map_legacy_student", { p_legacy_student_id: target.legacy_student_id, p_siswa_id: siswa.id });
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success(`Dipetakan. ${(r as { orders: number }).orders} order dipindah ke ${siswa.nama}`);
    setTarget(null); setSiswa(null);
    void qc.invalidateQueries({ queryKey: ["laundry_unmapped"] });
  };
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Siswa dari aplikasi lama yang belum cocok</CardTitle></CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Nama (aplikasi lama)</TableHead><TableHead>Kelas lama</TableHead><TableHead>NIK lama</TableHead><TableHead className="text-right">Tagihan terbuka</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Memuat…</TableCell></TableRow>}
            {!isLoading && (data ?? []).length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Semua siswa lama sudah cocok.</TableCell></TableRow>}
            {(data ?? []).map((r) => (
              <TableRow key={r.legacy_student_id}>
                <TableCell className="font-medium">{r.legacy_name}</TableCell>
                <TableCell>{r.legacy_class ?? "-"}</TableCell>
                <TableCell className="font-mono text-xs">{r.legacy_nik ?? "-"}</TableCell>
                <TableCell className="text-right">{r.unpaid_orders}</TableCell>
                <TableCell><Button size="sm" variant="outline" onClick={() => setTarget(r)}>Cocokkan</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <Dialog open={!!target} onOpenChange={(o) => { if (!o) { setTarget(null); setSiswa(null); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cocokkan "{target?.legacy_name}"</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Pilih siswa Hijrah yang sama. Order dan saldo Wadiah dari aplikasi lama ikut dipindah.</p>
          <LaundrySiswaPicker value={siswa} onChange={setSiswa} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>Batal</Button>
            <Button disabled={!siswa} onClick={simpan}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default function LaundryPengaturan() {
  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Pengaturan Laundry</h1>
        <p className="text-sm text-muted-foreground">Harga, mitra, bagi hasil, Wadiah, dan jurnal otomatis.</p>
      </div>
      <Tabs defaultValue="harga">
        <TabsList>
          <TabsTrigger value="harga">Harga</TabsTrigger>
          <TabsTrigger value="mitra">Mitra</TabsTrigger>
          <TabsTrigger value="umum">Bagi hasil & jurnal</TabsTrigger>
          <TabsTrigger value="siswa">Siswa aplikasi lama</TabsTrigger>
        </TabsList>
        <TabsContent value="harga"><TabHarga /></TabsContent>
        <TabsContent value="mitra"><TabMitra /></TabsContent>
        <TabsContent value="umum"><TabUmum /></TabsContent>
        <TabsContent value="siswa"><TabSiswaLama /></TabsContent>
      </Tabs>
    </div>
  );
}
