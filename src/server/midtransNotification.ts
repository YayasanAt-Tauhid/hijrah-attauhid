/**
 * Server route: POST /api/midtrans-notification
 * Migrasi dari supabase/functions/midtrans-notification.
 *
 * Webhook publik yang dipanggil server Midtrans (bukan frontend). Verifikasi
 * signature, update status transaksi, buat record pembayaran + auto-jurnal,
 * dan kirim notifikasi ke orang tua saat pembayaran lunas.
 *
 * PENTING: setelah migrasi, ubah "Notification URL" di dashboard Midtrans ke
 *   https://<domain-anda>/api/midtrans-notification
 */
import { createAdminClient, readEnv } from "@/server/supabase";
import { kirimPushKeOrtu } from "@/server/push";
import { isUangPangkalPaymentName } from "@/lib/installment";
import { processLaundryNotification } from "@/server/laundryMidtrans";

async function sha512(str: string): Promise<string> {
  const data = new TextEncoder().encode(str);
  const hashBuffer = await crypto.subtle.digest("SHA-512", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function tanggalJakarta(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

type ItemValidasi = {
  siswa_id: string;
  jenis_id: string;
  bulan: number | null;
  jumlah: number | string;
  tahun_ajaran_id: string | null;
  tagihan_id: string | null;
};

/**
 * Validasi ulang item terhadap tagihan exact. Untuk tagihan sekali bayar yang
 * sudah jatuh tempo, transaksi boleh lebih kecil dari sisa (cicilan).
 * Mengembalikan pesan galat, atau null bila item valid.
 */
async function validasiItemTerhadapTagihan(
  admin: ReturnType<typeof createAdminClient>,
  item: ItemValidasi,
  jenisNama: string | null | undefined,
): Promise<string | null> {
  // Tanpa tagihan_id dan tanpa tahun ajaran, tagihan tidak dapat dicocokkan.
  // Jangan kirim `eq(tahun_ajaran_id, null)` ke database (error uuid "null").
  if (!item.tagihan_id && !item.tahun_ajaran_id) {
    return "Item pembayaran tidak terkait tagihan (tagihan_id dan tahun ajaran kosong)";
  }

  let tagihanQuery = admin
    .from("tagihan")
    .select("id, nominal, status, bulan")
    .eq("siswa_id", item.siswa_id)
    .eq("jenis_id", item.jenis_id);
  if (item.tahun_ajaran_id) tagihanQuery = tagihanQuery.eq("tahun_ajaran_id", item.tahun_ajaran_id);

  if (item.tagihan_id) {
    tagihanQuery = tagihanQuery.eq("id", item.tagihan_id);
  } else {
    tagihanQuery =
      item.bulan === 0 || item.bulan == null
        ? tagihanQuery.is("bulan", null)
        : tagihanQuery.eq("bulan", item.bulan);
  }

  const { data: tagihanAktif, error: tagihanError } = await tagihanQuery.maybeSingle();
  if (tagihanError) return "Gagal memvalidasi tagihan saat ini: " + tagihanError.message;
  if (!tagihanAktif || !["belum_bayar", "sebagian", "terjadwal"].includes(tagihanAktif.status)) {
    return "Tagihan sudah tidak aktif atau sudah diselesaikan";
  }

  const { data: paidRows, error: paidError } = await admin
    .from("pembayaran")
    .select("jumlah")
    .eq("tagihan_id", tagihanAktif.id);
  if (paidError) return "Gagal menghitung sisa tagihan: " + paidError.message;

  const totalSudahBayar = (paidRows || []).reduce((sum, row) => sum + Number(row.jumlah || 0), 0);
  const nominalTagihan = Math.round(Number(tagihanAktif.nominal) || 0);
  const sisaTagihan = Math.max(nominalTagihan - totalSudahBayar, 0);
  const nominalTransaksi = Math.round(Number(item.jumlah) || 0);
  const cicilanDiizinkan =
    (item.bulan === 0 || item.bulan == null) &&
    (tagihanAktif.status !== "terjadwal" || isUangPangkalPaymentName(jenisNama));

  if (
    sisaTagihan <= 0 ||
    nominalTransaksi <= 0 ||
    nominalTransaksi > sisaTagihan ||
    (!cicilanDiizinkan && nominalTransaksi !== sisaTagihan)
  ) {
    return "Nominal transaksi Rp " + nominalTransaksi.toLocaleString("id-ID") +
      " tidak valid terhadap sisa tagihan Rp " + sisaTagihan.toLocaleString("id-ID");
  }
  return null;
}

export async function handleNotification(request: Request): Promise<Response> {
  try {
    const notification = await request.json();

    const {
      order_id,
      transaction_id,
      gross_amount,
      transaction_status,
      payment_type,
      signature_key,
      status_code,
      fraud_status,
    } = notification;

    // 0. Akun Midtrans dipakai bersama beberapa aplikasi lewat webhook
    //    forwarder yang broadcast ke semua endpoint terdaftar. Notifikasi
    //    order_id milik aplikasi lain diabaikan lebih awal di sini supaya
    //    tidak membebani DB dengan query yang pasti tidak ketemu.
    if (typeof order_id !== "string" || !order_id.startsWith("HAT-")) {
      return new Response(
        JSON.stringify({ message: "Ignored: bukan order Hijrah At-Tauhid" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // 1. Verifikasi signature Midtrans
    const serverKey = readEnv("MIDTRANS_SERVER_KEY") || "";
    const expectedSignature = await sha512(
      `${order_id}${status_code}${gross_amount}${serverKey}`
    );
    if (signature_key !== expectedSignature) {
      return new Response("Invalid signature", { status: 403 });
    }

    // Client service-role dibuat SETELAH notifikasi terbukti sah dan memang
    // milik kita. Dulu dibuat di baris pertama handler, DI LUAR blok try:
    // kalau env belum lengkap, `createAdminClient()` melempar tanpa tertangkap
    // sehingga worker membalas 5xx mentah — dan notifikasi milik aplikasi lain
    // pun ikut gagal, padahal seharusnya cukup dibalas "Ignored" di atas.
    const admin = createAdminClient();

    // 1b. Pembayaran Laundry (HAT-LDR-...) punya sesi dan jurnal sendiri.
    if (order_id.startsWith("HAT-LDR-")) {
      const hasil = await processLaundryNotification(admin, notification);
      return Response.json(hasil.body, { status: hasil.status });
    }

    // 2. Ambil transaksi.
    //    `maybeSingle()` (bukan `single()`) supaya "tidak ada baris" pulang
    //    sebagai data null, bukan error — dengan begitu `txFetchError` benar-
    //    benar hanya berisi kegagalan nyata (koneksi, key salah, permission,
    //    relasi embed), yang wajib dibedakan dari order milik aplikasi lain.
    const { data: transaksi, error: txFetchError } = await admin
      .from("transaksi_midtrans")
      .select("*, transaksi_midtrans_item(*)")
      .eq("order_id", order_id)
      .maybeSingle();
    // Dulu `txFetchError || !transaksi` sama-sama dibalas 404 "Order not
    // found", sehingga salah konfigurasi tidak bisa dibedakan dari order yang
    // memang bukan milik kita — persis yang bikin diagnosis webhook berputar.
    if (txFetchError) {
      return new Response(
        JSON.stringify({
          message: "Gagal mengambil transaksi",
          order_id,
          error: txFetchError.message,
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
    if (!transaksi) {
      return new Response("Order not found", { status: 404 });
    }

    if (transaksi.status === "paid" && transaksi.transaksi_midtrans_item?.every(item => item.pembayaran_id)) {
      return Response.json({ message: "Already booked", order_id, status: "paid" });
    }

    // 3. Tentukan status baru
    let newStatus: string = transaksi.status;
    let paidAt: string | null = null;

    if (
      transaction_status === "capture" ||
      transaction_status === "settlement"
    ) {
      if (transaction_status === "capture" && fraud_status !== "accept") {
        newStatus = "failed";
      } else {
        newStatus = "paid";
        paidAt = new Date().toISOString();
      }
    } else if (
      transaction_status === "deny" ||
      transaction_status === "cancel" ||
      transaction_status === "failure"
    ) {
      newStatus = "failed";
    } else if (transaction_status === "expire") {
      newStatus = "expired";
    } else if (transaction_status === "pending") {
      newStatus = "pending";
    }

    // Delayed notifications must not reopen a closed session or erase a
    // confirmed payment. Paid retries still run the idempotent item RPC.
    if (newStatus !== "paid" && (transaksi.status === "paid" || (transaksi as any).gateway_closed_at)) {
      return Response.json({ message: "Ignored: status already final", order_id });
    }

    // 4. Update transaksi
    const { error: updateError } = await admin
      .from("transaksi_midtrans")
      .update({
        status: newStatus,
        payment_type,
        midtrans_transaction_id: transaction_id,
        midtrans_payment_status: transaction_status,
        fraud_status: fraud_status || null,
        paid_at: transaksi.paid_at || paidAt,
        metadata: { ...(transaksi.metadata as Record<string, unknown> || {}), ...notification },
      })
      .eq("order_id", order_id);
    if (updateError) throw updateError;

    // 5. Jika PAID → proses pembayaran + jurnal SECARA ATOMIK per item
    //    via RPC proses_pembayaran_midtrans_dengan_kuitansi_atomik. Setiap item sukses/gagal
    //    independen (dicatat di hasilItems), tidak lagi ada silent-catch:
    //    kegagalan jurnal SELALU berarti pembayaran juga tidak tercatat untuk
    //    item itu (rollback RPC), dan errornya disimpan ke metadata transaksi.
    let itemProcessingFailed = false;
    if (newStatus === "paid") {
      const items = transaksi.transaksi_midtrans_item || [];
      const isPmbPublic = (transaksi.metadata as Record<string, unknown> | null)?.source === "pmb_public";
      // Tanggal pembukuan mengikuti hari operasional sekolah (WIB), bukan UTC.
      // Tanpa ini, pembayaran antara 00.00–06.59 WIB tercatat sebagai hari sebelumnya.
      const today = tanggalJakarta();

      // Close older sibling sessions promptly; periodic reconciliation retries
      // closure failures. Never let an unavailable gateway prevent booking funds.
      try {
        const { closeOnlineSessionsForBills } = await import("./midtransSessions");
        await closeOnlineSessionsForBills(items.map(i => i.tagihan_id).filter((id): id is string => !!id), "online_payment_received", transaksi.id);
      } catch (error) {
        console.error("Sibling session closure deferred", order_id, error instanceof Error ? error.message : "unknown");
      }

      // Ambil akun Bank Midtrans (debit) sekali di awal
      const { data: bankMidtransSetting } = await admin
        .from("pengaturan_akun")
        .select("akun_id")
        .eq("kode_setting", "bank_midtrans")
        .maybeSingle();
      const bankMidtransId = bankMidtransSetting?.akun_id ?? null;

      const hasilItems: Array<{
        item_id: string;
        success: boolean;
        pembayaran_id?: string;
        jurnal_id?: string;
        error?: string;
      }> = [];

      for (const item of items) {
        // Skip jika item ini sudah pernah diproses (idempotent terhadap retry webhook)
        if (item.pembayaran_id) {
          hasilItems.push({ item_id: item.id, success: true, pembayaran_id: item.pembayaran_id });
          continue;
        }

        const { data: jenis } = await admin
          .from("jenis_pembayaran")
          .select("nama, departemen_id, akun_pendapatan_id")
          .eq("id", item.jenis_id)
          .single();

        // Biaya pendaftaran SPMB (`pmb_public`) memang bukan tagihan: itemnya
        // tanpa tagihan_id/tahun_ajaran_id, jadi tidak ada tagihan yang divalidasi.
        // Kebenaran nominal dijaga signature Midtrans + pencocokan item di RPC.
        const lewatiValidasiTagihan = !item.tagihan_id && isPmbPublic;
        if (!lewatiValidasiTagihan) {
          const galat = await validasiItemTerhadapTagihan(admin, item, jenis?.nama);
          if (galat) {
            hasilItems.push({ item_id: item.id, success: false, error: galat });
            continue;
          }
        }

        const { data: rpcResult, error: rpcErr } = await (admin as any).rpc(
          "proses_pembayaran_midtrans_dengan_kuitansi_atomik",
          {
            p_transaksi_item_id: item.id,
            p_siswa_id: item.siswa_id,
            p_jenis_id: item.jenis_id,
            p_bulan: item.bulan,
            p_jumlah: item.jumlah,
            p_tanggal_bayar: today,
            p_departemen_id: jenis?.departemen_id || item.departemen_id || null,
            p_tahun_ajaran_id: item.tahun_ajaran_id || null,
            p_order_id: order_id,
            p_payment_type: payment_type,
            p_kas_akun_id: bankMidtransId,
            p_kredit_akun_id: jenis?.akun_pendapatan_id ?? null,
            p_jenis_nama: jenis?.nama || "Pembayaran",
          }
        );

        if (rpcErr) {
          hasilItems.push({ item_id: item.id, success: false, error: rpcErr.message });
          continue;
        }

        const r = rpcResult as { pembayaran_id: string; jurnal_id: string };
        hasilItems.push({
          item_id: item.id,
          success: true,
          pembayaran_id: r.pembayaran_id,
          jurnal_id: r.jurnal_id,
        });
      }

      const adaGagal = hasilItems.some((h) => !h.success);
      itemProcessingFailed = adaGagal;

      // Simpan hasil pemrosesan ke metadata — SELALU tercatat, bukan silent.
      // Keep item failures for reconciliation and allow gateway retries.
      await admin
        .from("transaksi_midtrans")
        .update({
          metadata: {
            ...(transaksi.metadata as Record<string, unknown> || {}),
            ...notification,
            item_processing: hasilItems,
            ada_item_gagal_jurnal: adaGagal,
          },
        })
        .eq("order_id", order_id);

      if (adaGagal && (transaksi.metadata as any)?.ada_item_gagal_jurnal) {
        return Response.json({ message: "Bookkeeping requires reconciliation", order_id }, { status: 500 });
      }

      // Notifikasi orang tua (in-app + push ke perangkat mobile) — best-effort.
      // Jika ada mismatch nominal / kegagalan item, jangan menyatakan pembayaran
      // sudah berhasil dibukukan.
      const judulNotif = adaGagal
        ? "Pembayaran Perlu Verifikasi"
        : "Pembayaran Berhasil";
      const pesanNotif = adaGagal
        ? "Pembayaran Midtrans order " + order_id +
          " telah diterima, tetapi ada tagihan yang berubah atau belum dapat dibukukan otomatis. Silakan hubungi admin/TU untuk verifikasi."
        : "Pembayaran " + items.length + " tagihan senilai Rp " +
          Number(transaksi.total_amount).toLocaleString("id-ID") +
          " berhasil diproses via " + payment_type + ". Order: " + order_id;
      try {
        await admin.from("notifikasi_ortu").insert({
          user_id: transaksi.user_id,
          judul: judulNotif,
          pesan: pesanNotif,
          tipe: "pembayaran",
          url: `/portal/pembayaran?order=${order_id}`,
          dibaca: false,
        });
      } catch {
        // best-effort
      }
      await kirimPushKeOrtu(admin, transaksi.user_id, judulNotif, pesanNotif, {
        url: "/riwayat",
        order_id,
      });
    }

    return new Response(
      JSON.stringify({ message: "OK", order_id, status: newStatus }),
      { headers: { "Content-Type": "application/json" }, status: itemProcessingFailed ? 500 : 200 }
    );
  } catch (error) {
    // Allow the gateway to retry real processing failures.
    return new Response(
      JSON.stringify({
        message: "Error logged",
        error: error instanceof Error ? error.message : "unknown",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
