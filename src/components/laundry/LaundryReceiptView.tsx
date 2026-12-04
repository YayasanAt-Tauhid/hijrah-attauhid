import type { LaundryPrice } from "@/hooks/useLaundry";
import { categoryLabel } from "@/hooks/useLaundry";
import { formatQuantity, formatRupiah, laundryMethodLabel } from "@/lib/laundry";
import type { LaundryReceipt } from "@/server/laundry";

/** Struk kasir laundry (juga dipakai untuk cetak). */
export function LaundryReceiptView({ receipt, prices }: { receipt: LaundryReceipt; prices?: LaundryPrice[] }) {
  const p = receipt.payment;
  const baris = (label: string, nilai: string, tebal = false) => (
    <div className={`flex justify-between ${tebal ? "font-semibold" : ""}`}><span>{label}</span><span className="tabular-nums">{nilai}</span></div>
  );
  return (
    <div className="laundry-receipt space-y-2 font-mono text-xs print:text-[11px]">
      <div className="text-center">
        <div className="font-bold">LAUNDRY AT-TAUHID</div>
        <div>{p.receipt_number}</div>
        <div>{new Date(p.paid_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</div>
      </div>
      <div className="border-t border-dashed pt-1">
        <div>{receipt.siswa?.nama ?? "-"}</div>
        <div>{receipt.siswa?.kelas ?? ""} {receipt.siswa?.nis ? `· ${receipt.siswa.nis}` : ""}</div>
      </div>
      <div className="space-y-0.5 border-t border-dashed pt-1">
        {receipt.orders.map((o) => (
          <div key={o.id} className="flex justify-between gap-2">
            <span>{new Date(o.laundry_date + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "2-digit" })} {categoryLabel(prices, o.category)} {formatQuantity(o)}</span>
            <span className="tabular-nums">{formatRupiah(o.total_price)}</span>
          </div>
        ))}
      </div>
      <div className="space-y-0.5 border-t border-dashed pt-1">
        {baris("Total", formatRupiah(p.total_bill), true)}
        {p.wadiah_used > 0 && baris("Saldo Wadiah dipakai", "-" + formatRupiah(p.wadiah_used))}
        {p.rounding_discount > 0 && baris("Pembulatan (sedekah)", "-" + formatRupiah(p.rounding_discount))}
        {baris("Dibayar", formatRupiah(p.amount_due), true)}
        {baris("Cara bayar", laundryMethodLabel(p.method))}
        {p.channel === "kasir" && baris("Uang diterima", formatRupiah(p.cash_received))}
        {p.change_amount > 0 && baris("Kembalian", formatRupiah(p.change_amount))}
        {p.change_to_wadiah > 0 && baris("Disimpan ke Wadiah", formatRupiah(p.change_to_wadiah))}
        {baris("Saldo Wadiah sekarang", formatRupiah(receipt.wadiahBalanceAfter))}
      </div>
      <div className="border-t border-dashed pt-1 text-center">
        Semua transaksi atas dasar saling rela (antaradin). Jazakumullahu khairan.
      </div>
    </div>
  );
}
