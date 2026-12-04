import { Shirt, Store, UtensilsCrossed, type LucideIcon } from "lucide-react";

export interface LayananPortal {
  key: string;
  label: string;
  sub: string;
  href: string;
  icon: LucideIcon;
  tint: string;
  /** Belum tersedia: tampil "Segera hadir" dan tidak bisa dibuka. */
  segera?: boolean;
}

// Daftar aplikasi layanan di portal orang tua. Tambah layanan baru di sini.
export const LAYANAN_PORTAL: LayananPortal[] = [
  { key: "laundry", label: "Laundry", sub: "Tagihan cucian & saldo Wadiah", href: "/portal/layanan/laundry", icon: Shirt, tint: "bg-sky-100 text-sky-700" },
  { key: "kantin", label: "Kantin", sub: "Segera hadir", href: "/portal/layanan", icon: UtensilsCrossed, tint: "bg-orange-100 text-orange-700", segera: true },
  { key: "mart", label: "Mart", sub: "Segera hadir", href: "/portal/layanan", icon: Store, tint: "bg-violet-100 text-violet-700", segera: true },
];
