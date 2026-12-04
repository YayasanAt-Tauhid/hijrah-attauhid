import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRupiah, laundryErrorMessage } from "@/lib/laundry";
import { laundryCancelCheckout, laundryPendingOnline, laundryResumeCheckout } from "@/server/laundry";

const waktu = (ts: string) =>
  new Date(ts).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

/**
 * Pembayaran online Laundry yang belum selesai: lanjutkan di halaman Midtrans yang
 * sama, atau batalkan supaya cucian bisa dipilih lagi (seperti pembayaran SPP).
 */
export function LaundryPembayaranTertunda({ studentId, onChanged }: { studentId: string; onChanged: () => void }) {
  const [konfirmasi, setKonfirmasi] = useState<string | null>(null);
  const { data: tertunda = [], refetch } = useQuery({
    queryKey: ["portal-laundry-tertunda", studentId],
    enabled: !!studentId,
    queryFn: () => laundryPendingOnline({ data: { studentId } }),
  });
  const lanjut = useMutation({
    mutationFn: (orderId: string) => laundryResumeCheckout({ data: { orderId } }),
    onSuccess: (r) => window.location.assign(r.redirect_url),
    onError: (e) => { toast.error(laundryErrorMessage(e)); void refetch(); onChanged(); },
  });
  const batal = useMutation({
    mutationFn: (orderId: string) => laundryCancelCheckout({ data: { orderId } }),
    onSuccess: () => { toast.success("Pembayaran online dibatalkan. Cucian bisa dipilih lagi."); setKonfirmasi(null); void refetch(); onChanged(); },
    onError: (e) => { toast.error(laundryErrorMessage(e)); setKonfirmasi(null); void refetch(); onChanged(); },
  });
  if (tertunda.length === 0) return null;
  const sibuk = lanjut.isPending || batal.isPending;

  return (
    <div className="space-y-2">
      {tertunda.map((t) => (
        <div key={t.order_id} className="rounded-[1.125rem] border border-amber-300 bg-amber-50 p-4 text-sm shadow-sm">
          <div className="flex items-start gap-2">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-amber-900">Pembayaran online belum selesai</p>
              <p className="text-amber-900">
                {formatRupiah(t.amount)} untuk {t.order_count} cucian, dibuat {waktu(t.created_at)}.
                {t.can_resume
                  ? " Lanjutkan pembayaran tersebut, atau batalkan untuk memilih cara bayar lain."
                  : " Batas waktunya sudah habis. Batalkan agar cucian bisa dibayar ulang."}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {t.can_resume && (
              <Button size="sm" disabled={sibuk} onClick={() => lanjut.mutate(t.order_id)}>
                <ExternalLink className="mr-2 h-4 w-4" />Lanjutkan pembayaran
              </Button>
            )}
            {konfirmasi === t.order_id ? (
              <>
                <Button size="sm" variant="destructive" disabled={sibuk} onClick={() => batal.mutate(t.order_id)}>
                  {batal.isPending ? "Membatalkan…" : "Ya, batalkan"}
                </Button>
                <Button size="sm" variant="outline" disabled={sibuk} onClick={() => setKonfirmasi(null)}>Tidak</Button>
              </>
            ) : (
              <Button size="sm" variant="outline" disabled={sibuk} onClick={() => setKonfirmasi(t.order_id)}>
                <X className="mr-2 h-4 w-4" />Batalkan
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
