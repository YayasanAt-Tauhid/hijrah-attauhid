/**
 * Bagian Midtrans modul Laundry yang dipakai handler notifikasi. Dipisah dari
 * server/laundry.ts agar handler notifikasi tidak ikut memuat server function
 * (auth/klien browser).
 */
import type { createAdminClient } from "./supabase";
import type { Json } from "@/integrations/supabase/types";

type Admin = ReturnType<typeof createAdminClient>;

export function laundryOrderId(now = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  return `HAT-LDR-${date}-${random}`;
}

// ─── Notifikasi Midtrans (dipanggil handleNotification) ──────────────────────

export interface LaundryNotification {
  order_id: string;
  transaction_status?: string;
  fraud_status?: string;
  payment_type?: string;
  gross_amount?: string | number;
  settlement_time?: string;
  transaction_time?: string;
}

/** Status Midtrans yang sudah tervalidasi signature-nya → lunasi atau lepaskan. */
export async function processLaundryNotification(
  admin: Admin,
  n: LaundryNotification,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const st = n.transaction_status;
  const paid = st === "settlement" || (st === "capture" && (n.fraud_status ?? "accept") === "accept");
  await admin.from("laundry_midtrans_sessions")
    .update({ last_notification: n as unknown as Json, updated_at: new Date().toISOString() })
    .eq("order_id", n.order_id);
  if (paid) {
    const waktu = n.settlement_time || n.transaction_time;
    // Waktu Midtrans dalam WIB tanpa zona.
    const paidAt = waktu ? new Date(waktu.replace(" ", "T") + "+07:00").toISOString() : new Date().toISOString();
    const { data, error } = await admin.rpc("laundry_settle_midtrans", {
      p_order_id: n.order_id,
      p_gross_amount: Math.round(Number(n.gross_amount ?? 0)),
      p_payment_type: n.payment_type ?? "qris",
      p_paid_at: paidAt,
    });
    if (error) {
      console.error("Laundry settlement failed", n.order_id, error.message);
      return { status: 500, body: { message: "Laundry settlement requires reconciliation", order_id: n.order_id } };
    }
    return { status: 200, body: { message: "OK", order_id: n.order_id, result: data } };
  }
  if (st === "expire" || st === "cancel" || st === "deny" || st === "failure") {
    await admin.rpc("laundry_release_midtrans_session", {
      p_order_id: n.order_id, p_status: st === "expire" ? "expired" : st === "cancel" ? "cancelled" : "failed",
    });
  }
  return { status: 200, body: { message: "OK", order_id: n.order_id, status: st } };
}
