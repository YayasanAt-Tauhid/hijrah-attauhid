/**
 * Riwayat pembayaran Portal Orang Tua, dibangun dari kuitansi resmi.
 *
 * Tabel kuitansi sengaja tertutup RLS untuk browser, jadi dibaca di sini
 * dengan admin client. Batas aksesnya: daftar anak SELALU diambil dari
 * `ortu_siswa` milik akun yang login (tidak menerima daftar dari browser),
 * dan hanya item kuitansi milik anak itu yang dikembalikan
 * (lihat susunRiwayatPortal). Transaksi Midtrans yang belum lunas hanya
 * milik akun ini sendiri; token Snap tidak ikut dikirim.
 */
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware, requireContext } from "./auth";
import { createAdminClient } from "./supabase";
import {
  susunRiwayatPortal,
  type AnakRow,
  type PembayaranRow,
  type ReceiptItemRow,
  type ReceiptRow,
  type RiwayatPortalItem,
  type TagihanRow,
  type TransaksiRow,
} from "@/lib/portalRiwayatData";

const BATAS_KUITANSI = 200;
const BATAS_PEMBAYARAN_LAMA = 500;
const BATAS_TRANSAKSI = 200;
const POTONGAN = 100; // jumlah nilai per filter `in` agar URL PostgREST tidak terlalu panjang

const TX_SELECT =
  "id, order_id, user_id, status, payment_type, total_amount, biaya_admin, created_at, paid_at, expired_at, gateway_closed_at, snap_token, transaksi_midtrans_item(id, nama_item, jumlah, pembayaran_id, tagihan_id)";

type Admin = ReturnType<typeof createAdminClient>;

function potong<T>(values: T[]): T[][] {
  const hasil: T[][] = [];
  for (let i = 0; i < values.length; i += POTONGAN) hasil.push(values.slice(i, i + POTONGAN));
  return hasil;
}

async function ambilIn<T>(
  admin: Admin,
  table: string,
  select: string,
  kolom: string,
  nilai: string[],
  pesan: string,
): Promise<T[]> {
  const unik = [...new Set(nilai.filter(Boolean))];
  if (unik.length === 0) return [];
  const hasil = await Promise.all(
    potong(unik).map((bagian) => (admin as any).from(table).select(select).in(kolom, bagian)),
  );
  const rows: T[] = [];
  for (const { data, error } of hasil) {
    if (error) throw new Error(`${pesan}: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
  }
  return rows;
}

function petaTransaksi(row: any): TransaksiRow {
  return {
    id: row.id,
    order_id: row.order_id,
    user_id: row.user_id ?? null,
    status: row.status,
    payment_type: row.payment_type ?? null,
    total_amount: row.total_amount,
    biaya_admin: row.biaya_admin ?? 0,
    created_at: row.created_at ?? null,
    paid_at: row.paid_at ?? null,
    expired_at: row.expired_at ?? null,
    gateway_closed_at: row.gateway_closed_at ?? null,
    snap_token: row.snap_token ?? null,
    items: (row.transaksi_midtrans_item ?? []).map((i: any) => ({
      id: i.id,
      nama_item: i.nama_item,
      jumlah: i.jumlah,
      pembayaran_id: i.pembayaran_id ?? null,
      tagihan_id: i.tagihan_id ?? null,
    })),
  };
}

export const getPortalRiwayat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<RiwayatPortalItem[]> => {
    const admin = createAdminClient();
    const { userId } = requireContext(context);

    const [{ data: links, error: linkError }, { data: txSendiri, error: txError }] = await Promise.all([
      (admin as any)
        .from("ortu_siswa")
        .select("siswa_id, siswa:siswa_id(id, nama, nis, nisn, kelas_siswa(aktif, kelas:kelas_id(nama, departemen:departemen_id(nama))))")
        .eq("user_id", userId),
      (admin as any)
        .from("transaksi_midtrans")
        .select(TX_SELECT)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(BATAS_TRANSAKSI),
    ]);
    if (linkError) throw new Error("Gagal membaca data anak: " + linkError.message);
    if (txError) throw new Error("Gagal membaca transaksi online: " + txError.message);

    const anak: AnakRow[] = (links ?? [])
      .filter((l: any) => l.siswa_id)
      .map((l: any) => {
        const kelasList = l.siswa?.kelas_siswa ?? [];
        const kelas = (kelasList.find((k: any) => k.aktif) ?? kelasList[0])?.kelas;
        return {
          id: l.siswa_id,
          nama: l.siswa?.nama ?? "-",
          nis: l.siswa?.nis ?? null,
          nisn: l.siswa?.nisn ?? null,
          kelas_nama: kelas?.nama ?? null,
          lembaga_nama: kelas?.departemen?.nama ?? null,
        };
      });
    const anakIds = anak.map((a) => a.id);
    const transaksi: TransaksiRow[] = (txSendiri ?? []).map(petaTransaksi);

    let receipts: ReceiptRow[] = [];
    let receiptItems: ReceiptItemRow[] = [];
    let pembayaran: PembayaranRow[] = [];

    if (anakIds.length > 0) {
      const [{ data: itemAnak, error: itemAnakError }, { data: bayarRows, error: bayarError }] = await Promise.all([
        (admin as any)
          .from("payment_receipt_items")
          .select("receipt_id")
          .in("siswa_id", anakIds)
          .order("created_at", { ascending: false })
          .limit(BATAS_KUITANSI * 5),
        (admin as any)
          .from("pembayaran")
          .select("id, jumlah, bulan, tanggal_bayar, keterangan, siswa_id, jurnal_id, petugas_id, tagihan_id, jenis_pembayaran:jenis_id(nama), jurnal:jurnal_id(nomor), siswa:siswa_id(nama, nis, nisn)")
          .in("siswa_id", anakIds)
          .order("tanggal_bayar", { ascending: false })
          .limit(BATAS_PEMBAYARAN_LAMA),
      ]);
      if (itemAnakError) throw new Error("Gagal membaca kuitansi: " + itemAnakError.message);
      if (bayarError) throw new Error("Gagal membaca pembayaran: " + bayarError.message);

      const receiptIds: string[] = [...new Set<string>((itemAnak ?? []).map((r: any) => r.receipt_id as string))].slice(0, BATAS_KUITANSI);
      [receipts, receiptItems] = await Promise.all([
        ambilIn<ReceiptRow>(admin, "payment_receipts",
          "id, receipt_number, source, source_reference, payment_date, payment_method, status, total_amount, cashier_employee_id, created_at",
          "id", receiptIds, "Gagal membaca kuitansi"),
        ambilIn<ReceiptItemRow>(admin, "payment_receipt_items",
          "id, receipt_id, payment_id, siswa_id, tagihan_id, line_no, amount, bulan, payment_type_name, period_label, description, status, student_name, student_nis, student_nisn, department_name",
          "receipt_id", receiptIds, "Gagal membaca item kuitansi"),
      ]);

      pembayaran = (bayarRows ?? []).map((p: any) => ({
        id: p.id,
        jumlah: p.jumlah,
        bulan: p.bulan ?? null,
        tanggal_bayar: p.tanggal_bayar,
        keterangan: p.keterangan ?? null,
        siswa_id: p.siswa_id ?? null,
        jurnal_id: p.jurnal_id ?? null,
        petugas_id: p.petugas_id ?? null,
        tagihan_id: p.tagihan_id ?? null,
        jenis_nama: p.jenis_pembayaran?.nama ?? null,
        jurnal_nomor: p.jurnal?.nomor ?? null,
        siswa_nama: p.siswa?.nama ?? null,
        siswa_nis: p.siswa?.nis ?? null,
        siswa_nisn: p.siswa?.nisn ?? null,
      }));

      // Kuitansi Midtrans yang order-nya dibuat akun lain (mis. link pembayaran
      // dari kasir): ambil transaksinya hanya untuk metode, jam, dan biaya admin.
      const orderSendiri = new Set(transaksi.map((t) => t.order_id));
      const orderLain = receipts
        .filter((r) => r.source === "midtrans" && r.source_reference && !orderSendiri.has(r.source_reference))
        .map((r) => r.source_reference as string);
      const txLain = await ambilIn<any>(admin, "transaksi_midtrans", TX_SELECT, "order_id", orderLain,
        "Gagal membaca transaksi online");
      transaksi.push(...txLain.map(petaTransaksi).map((t) => ({ ...t, items: [] })));
    }

    const tagihanIds = [
      ...receiptItems.map((i) => i.tagihan_id),
      ...pembayaran.map((p) => p.tagihan_id),
      ...transaksi.flatMap((t) => t.items.map((i) => i.tagihan_id)),
    ].filter(Boolean) as string[];
    const pegawaiIds = [
      ...receipts.map((r) => r.cashier_employee_id),
      ...pembayaran.map((p) => p.petugas_id),
    ].filter(Boolean) as string[];

    const [tagihan, pegawai] = await Promise.all([
      ambilIn<TagihanRow>(admin, "tagihan",
        "id, nominal, status, label_tampil, siswa_id, pembayaran!pembayaran_tagihan_id_fkey(jumlah)",
        "id", tagihanIds, "Gagal membaca tagihan"),
      ambilIn<{ id: string; nama: string | null }>(admin, "pegawai", "id, nama", "id", pegawaiIds,
        "Gagal membaca petugas"),
    ]);

    return susunRiwayatPortal({ userId, anak, receipts, receiptItems, pegawai, transaksi, pembayaran, tagihan });
  });
