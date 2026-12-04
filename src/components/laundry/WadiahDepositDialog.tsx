import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RupiahInput } from "@/components/shared/RupiahInput";
import { supabase } from "@/integrations/supabase/client";
import { formatRupiah, laundryErrorMessage } from "@/lib/laundry";
import type { SiswaLaundry } from "@/server/laundry";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siswa: SiswaLaundry;
  /** Dipanggil setelah setoran tersimpan, dengan id transaksinya (untuk cetak kwitansi). */
  onDone?: (transactionId?: string) => void;
}

export function WadiahDepositDialog({ open, onOpenChange, siswa, onDone }: Props) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"tunai" | "transfer">("tunai");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const simpan = async () => {
    const n = Number(amount || 0);
    if (n <= 0) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("laundry_wadiah_deposit", {
      p_student_id: siswa.id, p_amount: n, p_method: method, p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error(laundryErrorMessage(error));
    toast.success(`Setoran ${formatRupiah(n)} tersimpan. Saldo sekarang ${formatRupiah((data as { balance_after: number }).balance_after)}`);
    setAmount(""); setNotes(""); onOpenChange(false); onDone?.((data as { transaction_id?: string }).transaction_id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Setor saldo Wadiah: {siswa.nama}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="setor">Nominal</Label>
            <RupiahInput id="setor" value={amount} onChange={setAmount} />
          </div>
          <div className="space-y-1">
            <Label>Diterima lewat</Label>
            <RadioGroup value={method} onValueChange={(v) => setMethod(v as "tunai" | "transfer")} className="flex gap-4">
              <label className="flex items-center gap-2"><RadioGroupItem value="tunai" />Tunai</label>
              <label className="flex items-center gap-2"><RadioGroupItem value="transfer" />Transfer</label>
            </RadioGroup>
          </div>
          <div className="space-y-1">
            <Label htmlFor="cat">Catatan</Label>
            <Input id="cat" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="opsional, mis. transfer ayah" />
          </div>
          <p className="text-muted-foreground">Wadiah adalah titipan orang tua; dipakai untuk membayar laundry berikutnya.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Batal</Button>
          <Button disabled={busy || Number(amount || 0) <= 0} onClick={simpan}>Simpan setoran</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
