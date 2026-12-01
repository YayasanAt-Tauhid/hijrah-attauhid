import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatRupiah } from "@/hooks/useKeuangan";

type Pegawai = { id: string; nama: string };

interface Props {
  open: boolean;
  siswa: { id: string; nama: string };
  nominal?: number | null;
  onClose: () => void;
  onSuccess?: () => void;
}

const URL_VALID = /^https?:\/\/\S+$/i;

/**
 * Menggratiskan biaya pendaftaran SPMB 100% untuk anak PTK.
 * Server (spmb_gratiskan_pendaftaran_ptk) membuat potongan "Potongan Anak PTK",
 * tagihan Rp0 berstatus lunas, dan jurnal Dr 4602 / Cr 4104 secara atomik.
 */
export function DialogGratisPendaftaranPtk({ open, siswa, nominal, onClose, onSuccess }: Props) {
  const [cari, setCari] = useState("");
  const [pegawai, setPegawai] = useState<Pegawai | null>(null);
  const [dokumenUrl, setDokumenUrl] = useState("");
  const [catatan, setCatatan] = useState("");

  const kataKunci = cari.trim();
  const { data: hasilCari = [], isFetching } = useQuery({
    queryKey: ["spmb_cari_pegawai_ptk", kataKunci],
    enabled: open && !pegawai && kataKunci.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("spmb_cari_pegawai_ptk", { p_search: kataKunci });
      if (error) throw error;
      return (data ?? []) as Pegawai[];
    },
  });

  const url = dokumenUrl.trim();
  const siap = !!pegawai && URL_VALID.test(url);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!pegawai) throw new Error("Pilih pegawai orang tua PTK");
      const { data, error } = await supabase.rpc("spmb_gratiskan_pendaftaran_ptk", {
        p_siswa_id: siswa.id,
        p_pegawai_id: pegawai.id,
        p_dokumen_url: url,
        p_catatan: catatan.trim() || null,
      });
      if (error) throw error;
      return data as { nomor_jurnal?: string | null } | null;
    },
    onSuccess: (data) => {
      toast.success(
        `Biaya pendaftaran ${siswa.nama} digratiskan` + (data?.nomor_jurnal ? ` (jurnal ${data.nomor_jurnal})` : ""),
      );
      onSuccess?.();
      onClose();
    },
    onError: (e: any) => toast.error(e?.message || "Gagal menggratiskan biaya pendaftaran"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Gratiskan Pendaftaran (Anak PTK)</DialogTitle>
          <DialogDescription>
            Biaya pendaftaran calon murid ini dipotong 100% karena orang tuanya pegawai/PTK. Sistem langsung
            mencatat tagihan Rp0 berstatus lunas beserta jurnalnya. Tindakan ini tidak dapat dibatalkan dari halaman ini.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="rounded-md border p-3">
            <p className="font-semibold">{siswa.nama}</p>
            <p className="text-muted-foreground">Biaya pendaftaran: {formatRupiah(Number(nominal || 0))} → Rp0</p>
          </div>

          <div>
            <Label htmlFor="ptk-cari-pegawai">Cari pegawai (orang tua PTK) *</Label>
            {pegawai ? (
              <div className="mt-1 flex items-center justify-between rounded-md border px-3 py-2">
                <span>{pegawai.nama}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setPegawai(null); setCari(""); }}>
                  Ganti
                </Button>
              </div>
            ) : (
              <>
                <Input
                  id="ptk-cari-pegawai"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
                  placeholder="Ketik minimal 2 huruf nama pegawai"
                />
                {kataKunci.length >= 2 && (
                  <div className="mt-1 max-h-48 overflow-y-auto rounded-md border">
                    {isFetching && hasilCari.length === 0 ? (
                      <p className="px-3 py-2 text-muted-foreground">Mencari…</p>
                    ) : hasilCari.length === 0 ? (
                      <p className="px-3 py-2 text-muted-foreground">Pegawai aktif tidak ditemukan.</p>
                    ) : (
                      hasilCari.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="block w-full px-3 py-2 text-left hover:bg-accent"
                          onClick={() => setPegawai(p)}
                        >
                          {p.nama}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <Label htmlFor="ptk-dokumen">Tautan bukti PTK *</Label>
            <Input
              id="ptk-dokumen"
              value={dokumenUrl}
              onChange={(e) => setDokumenUrl(e.target.value)}
              placeholder="https://drive.google.com/…"
            />
            <p className="mt-1 text-xs text-muted-foreground">Misalnya SK pegawai atau surat keterangan di Google Drive.</p>
          </div>

          <div>
            <Label htmlFor="ptk-catatan">Catatan</Label>
            <Textarea id="ptk-catatan" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Opsional" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Batal</Button>
          <Button onClick={() => mutation.mutate()} disabled={!siap || mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : "Gratiskan pendaftaran"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
