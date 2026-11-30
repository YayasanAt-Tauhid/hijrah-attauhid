/**
 * Susun riwayat pembayaran Portal Orang Tua dari kuitansi resmi.
 *
 * Satu kartu = satu kuitansi (kasir maupun Midtrans) atau satu transaksi
 * online yang belum lunas. Pembayaran lama yang belum punya kuitansi
 * (sebelum arsitektur kuitansi 2 Okt 2026 dan alokasi rekon aplikasi lama)
 * dikelompokkan per jurnal. Fungsi ini murni agar mudah diuji; pengambilan
 * data ada di src/server/portalRiwayat.ts.
 */
import type { PrintKuitansiGabunganProps } from "@/components/shared/PrintKuitansiGabungan";
import { historyBillBalance, type HistoryBill, type HistoryBillBalance } from "./paymentHistory";
import { labelMetode, labelTagihanOrtu, metodeDariKeterangan } from "./portalRiwayatLabel";

export type PortalReceiptData = Omit<PrintKuitansiGabunganProps, "exportMode" | "onExportReady" | "orientation">;

export interface RiwayatPortalItem {
  key: string;
  order_id: string | null;
  /** Nomor kuitansi resmi, nomor jurnal (data lama), atau order ID. */
  nomor: string | null;
  tanggal: string | null;
  /** true bila sumbernya hanya tanggal (data lama), jam tidak ditampilkan. */
  tanpa_jam?: boolean;
  payment_type: string | null;
  metode_label: string;
  status: string;
  total_amount: number;
  biaya_admin: number;
  expired_at?: string | null;
  gateway_closed_at?: string | null;
  has_snap_token?: boolean;
  items: { id: string; nama_item: string; jumlah: number; balance?: HistoryBillBalance | null }[];
  receipt: PortalReceiptData;
}

export interface AnakRow {
  id: string;
  nama: string;
  nis: string | null;
  nisn: string | null;
  kelas_nama: string | null;
  lembaga_nama: string | null;
}

export interface ReceiptRow {
  id: string;
  receipt_number: string;
  source: string;
  source_reference: string | null;
  payment_date: string;
  payment_method: string | null;
  status: string;
  total_amount: number | string;
  cashier_employee_id: string | null;
  created_at: string | null;
}

export interface ReceiptItemRow {
  id: string;
  receipt_id: string;
  payment_id: string | null;
  siswa_id: string | null;
  tagihan_id: string | null;
  line_no: number;
  amount: number | string;
  bulan: number | null;
  payment_type_name: string;
  period_label: string | null;
  description: string | null;
  status: string;
  student_name: string;
  student_nis: string | null;
  student_nisn: string | null;
  department_name: string | null;
}

export interface TransaksiRow {
  id: string;
  order_id: string;
  user_id: string | null;
  status: string;
  payment_type: string | null;
  total_amount: number | string;
  biaya_admin: number | string | null;
  created_at: string | null;
  paid_at: string | null;
  expired_at: string | null;
  gateway_closed_at: string | null;
  snap_token: string | null;
  items: { id: string; nama_item: string; jumlah: number | string; pembayaran_id: string | null; tagihan_id: string | null }[];
}

export interface PembayaranRow {
  id: string;
  jumlah: number | string;
  bulan: number | null;
  tanggal_bayar: string;
  keterangan: string | null;
  siswa_id: string | null;
  jurnal_id: string | null;
  petugas_id: string | null;
  tagihan_id: string | null;
  jenis_nama: string | null;
  jurnal_nomor: string | null;
  siswa_nama: string | null;
  siswa_nis: string | null;
  siswa_nisn: string | null;
}

export interface TagihanRow extends HistoryBill {
  label_tampil?: string | null;
  siswa_id?: string | null;
}

export interface SumberRiwayatPortal {
  userId: string;
  anak: AnakRow[];
  receipts: ReceiptRow[];
  receiptItems: ReceiptItemRow[];
  pegawai: { id: string; nama: string | null }[];
  transaksi: TransaksiRow[];
  pembayaran: PembayaranRow[];
  tagihan: TagihanRow[];
}

const gabung = (values: (string | null | undefined)[]) =>
  [...new Set(values.map((v) => (v ?? "").trim()).filter(Boolean))].join(", ");

function identitasSiswa(nama: (string | null)[], nis: (string | null)[], nisn: (string | null)[]) {
  const siswa: { nama: string; nis?: string; nisn?: string } = { nama: gabung(nama) || "-" };
  const nisGabung = gabung(nis);
  const nisnGabung = gabung(nisn);
  if (nisGabung) siswa.nis = nisGabung;
  if (nisnGabung) siswa.nisn = nisnGabung;
  return siswa;
}

export function susunRiwayatPortal(src: SumberRiwayatPortal): RiwayatPortalItem[] {
  const anakIds = new Set(src.anak.map((a) => a.id));
  const anakById = new Map(src.anak.map((a) => [a.id, a]));
  const pegawai = new Map(src.pegawai.map((p) => [p.id, p.nama ?? ""]));
  const tagihan = new Map(src.tagihan.map((t) => [t.id, t]));
  const transaksiByOrder = new Map(src.transaksi.map((t) => [t.order_id, t]));
  const hasil: RiwayatPortalItem[] = [];

  // Semua payment_id yang sudah punya kuitansi (termasuk kuitansi void) tidak
  // boleh muncul lagi sebagai data lama.
  const paymentBerkuitansi = new Set(src.receiptItems.map((i) => i.payment_id).filter(Boolean) as string[]);
  const itemsByReceipt = new Map<string, ReceiptItemRow[]>();
  for (const item of src.receiptItems) {
    if (!item.siswa_id || !anakIds.has(item.siswa_id)) continue; // hanya anak sendiri
    const bucket = itemsByReceipt.get(item.receipt_id) ?? [];
    bucket.push(item);
    itemsByReceipt.set(item.receipt_id, bucket);
  }

  // ── A. Kuitansi resmi ──
  const orderBerkuitansi = new Set<string>();
  for (const r of src.receipts) {
    if (r.source === "midtrans" && r.source_reference) orderBerkuitansi.add(r.source_reference);
    if (r.status === "void") continue;
    const items = (itemsByReceipt.get(r.id) ?? []).sort((a, b) => a.line_no - b.line_no);
    if (items.length === 0) continue;

    const online = r.source === "midtrans";
    const tx = online && r.source_reference ? transaksiByOrder.get(r.source_reference) : undefined;
    const paymentType = online ? tx?.payment_type || r.payment_method : r.payment_method;
    const metode = online ? labelMetode(paymentType) || "Online" : (r.payment_method || "Tunai");
    const biayaAdmin = online && tx ? Number(tx.biaya_admin) || 0 : 0;
    const itemPaid = items.filter((i) => i.status !== "void");

    const tampil: RiwayatPortalItem["items"] = itemPaid.map((i) => {
      const bill = i.tagihan_id ? tagihan.get(i.tagihan_id) : undefined;
      return {
        id: i.id,
        nama_item: labelTagihanOrtu({
          label: bill?.label_tampil, jenis: i.payment_type_name, periode: i.period_label,
          bulan: i.bulan, namaSiswa: i.student_name,
        }),
        jumlah: Number(i.amount),
        balance: historyBillBalance(bill),
      };
    });
    if (biayaAdmin > 0) tampil.push({ id: `${r.id}-biaya-admin`, nama_item: "Biaya Admin", jumlah: biayaAdmin });

    const anakItem = items.map((i) => anakById.get(i.siswa_id!)).filter(Boolean) as AnakRow[];
    hasil.push({
      key: `kuitansi-${r.id}`,
      order_id: online ? r.source_reference : null,
      nomor: r.receipt_number,
      tanggal: tx?.paid_at || r.created_at || r.payment_date,
      tanpa_jam: !(tx?.paid_at || r.created_at),
      payment_type: paymentType,
      metode_label: metode,
      status: "paid",
      total_amount: itemPaid.reduce((s, i) => s + Number(i.amount), 0) + biayaAdmin,
      biaya_admin: biayaAdmin,
      items: tampil,
      receipt: {
        nomorBukti: r.receipt_number,
        tanggalBayar: r.payment_date,
        items: items.map((i) => ({
          id: i.id,
          jumlah: Number(i.amount),
          bulan: i.bulan ?? 0,
          jenisNama: i.payment_type_name,
          periodeLabel: i.period_label || undefined,
          status: i.status === "void" ? "void" : "paid",
        })),
        siswa: identitasSiswa(items.map((i) => i.student_name), items.map((i) => i.student_nis), items.map((i) => i.student_nisn)),
        kelasNama: gabung(anakItem.map((a) => a.kelas_nama)),
        lembagaNama: gabung(items.map((i) => i.department_name)) || gabung(anakItem.map((a) => a.lembaga_nama)),
        petugasNama: r.cashier_employee_id ? pegawai.get(r.cashier_employee_id) || undefined : (online ? "Pembayaran Online" : undefined),
        metode,
        receiptStatus: r.status as PortalReceiptData["receiptStatus"],
      },
    });
  }

  // ── B. Transaksi online milik akun ini (belum lunas, atau lunas tanpa kuitansi) ──
  const pembayaranOnline = new Set<string>();
  for (const tx of src.transaksi) {
    if (tx.user_id !== src.userId) continue;
    for (const i of tx.items) if (i.pembayaran_id) pembayaranOnline.add(i.pembayaran_id);
    if (tx.status === "paid" && orderBerkuitansi.has(tx.order_id)) continue;

    const biayaAdmin = Number(tx.biaya_admin) || 0;
    const items: RiwayatPortalItem["items"] = tx.items.map((i) => ({
      id: i.id,
      nama_item: i.nama_item,
      jumlah: Number(i.jumlah),
      balance: historyBillBalance(i.tagihan_id ? tagihan.get(i.tagihan_id) : undefined),
    }));
    const itemKuitansi = items.map((i) => ({ id: i.id, jenisNama: i.nama_item, jumlah: i.jumlah, bulan: 0 }));
    if (biayaAdmin > 0) items.push({ id: `${tx.id}-biaya-admin`, nama_item: "Biaya Admin", jumlah: biayaAdmin });
    const anakTx = src.anak.filter((a) => tx.items.some((i) => i.tagihan_id && tagihan.get(i.tagihan_id)?.siswa_id === a.id));
    const identitas = anakTx.length > 0 ? anakTx : src.anak;
    hasil.push({
      key: tx.id,
      order_id: tx.order_id,
      nomor: tx.order_id,
      tanggal: tx.status === "paid" ? tx.paid_at || tx.created_at : tx.created_at,
      payment_type: tx.payment_type,
      metode_label: labelMetode(tx.payment_type),
      status: tx.status,
      total_amount: Number(tx.total_amount) + biayaAdmin,
      biaya_admin: biayaAdmin,
      expired_at: tx.expired_at,
      gateway_closed_at: tx.gateway_closed_at,
      has_snap_token: Boolean(tx.snap_token),
      items,
      receipt: {
        nomorBukti: tx.order_id,
        tanggalBayar: tx.paid_at || tx.created_at || "",
        items: itemKuitansi,
        siswa: identitasSiswa(identitas.map((a) => a.nama), identitas.map((a) => a.nis), identitas.map((a) => a.nisn)),
        kelasNama: gabung(identitas.map((a) => a.kelas_nama)),
        lembagaNama: gabung(identitas.map((a) => a.lembaga_nama)),
        petugasNama: "Pembayaran Online",
        metode: labelMetode(tx.payment_type) || "Online",
      },
    });
  }

  // ── C. Pembayaran lama tanpa kuitansi, dikelompokkan per jurnal ──
  const grup = new Map<string, PembayaranRow[]>();
  for (const p of src.pembayaran) {
    if (!p.siswa_id || !anakIds.has(p.siswa_id)) continue;
    if (paymentBerkuitansi.has(p.id) || pembayaranOnline.has(p.id)) continue;
    const kunci = p.jurnal_id || p.id;
    const bucket = grup.get(kunci) ?? [];
    bucket.push(p);
    grup.set(kunci, bucket);
  }
  for (const [kunci, rows] of grup) {
    const online = rows.map((p) => metodeDariKeterangan(p.keterangan)).find(Boolean) ?? null;
    const metode = online ? labelMetode(online.paymentType) || "Online" : "Tunai";
    const pertama = rows[0];
    const nomor = pertama.jurnal_nomor ||
      `HT-${pertama.tanggal_bayar.replace(/-/g, "").slice(0, 8)}-${pertama.id.replace(/-/g, "").slice(0, 10).toUpperCase()}`;
    const anakGrup = rows.map((p) => anakById.get(p.siswa_id!)).filter(Boolean) as AnakRow[];
    const petugas = pertama.petugas_id ? pegawai.get(pertama.petugas_id) : undefined;
    hasil.push({
      key: `lama-${kunci}`,
      order_id: online?.orderId ?? null,
      nomor,
      tanggal: pertama.tanggal_bayar,
      tanpa_jam: true,
      payment_type: online?.paymentType ?? metode,
      metode_label: metode,
      status: "paid",
      total_amount: rows.reduce((s, p) => s + Number(p.jumlah), 0),
      biaya_admin: 0,
      items: rows.map((p) => {
        const bill = p.tagihan_id ? tagihan.get(p.tagihan_id) : undefined;
        return {
          id: p.id,
          nama_item: labelTagihanOrtu({
            label: bill?.label_tampil, jenis: p.jenis_nama || p.keterangan, bulan: p.bulan,
            namaSiswa: p.siswa_nama ?? anakById.get(p.siswa_id!)?.nama,
          }),
          jumlah: Number(p.jumlah),
          balance: historyBillBalance(bill),
        };
      }),
      receipt: {
        nomorBukti: nomor,
        tanggalBayar: pertama.tanggal_bayar,
        items: rows.map((p) => ({ id: p.id, jenisNama: p.jenis_nama || "Pembayaran", jumlah: Number(p.jumlah), bulan: Number(p.bulan || 0) })),
        siswa: identitasSiswa(rows.map((p) => p.siswa_nama), rows.map((p) => p.siswa_nis), rows.map((p) => p.siswa_nisn)),
        kelasNama: gabung(anakGrup.map((a) => a.kelas_nama)),
        lembagaNama: gabung(anakGrup.map((a) => a.lembaga_nama)),
        petugasNama: petugas || (online ? "Pembayaran Online" : undefined),
        metode,
      },
    });
  }

  const waktu = (k: RiwayatPortalItem) => (k.tanggal ? new Date(k.tanggal).getTime() : 0);
  return hasil.sort((a, b) => waktu(b) - waktu(a));
}
