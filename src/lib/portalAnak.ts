// Penyajian data anak di portal orang tua (tampilan saja, bukan logika bisnis).

// Dua huruf awal nama untuk lingkaran inisial pada kartu anak.
export function inisialNama(nama: string): string {
  return nama
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((kata) => kata.charAt(0))
    .join("")
    .toUpperCase();
}

// Kelas ditampilkan di sebelah nama; kata "Kelas" tidak diulang bila data
// sudah memuatnya.
export function labelKelas(kelas: string | null | undefined): string {
  const nilai = (kelas ?? "").trim();
  if (!nilai) return "";
  return /^kelas\b/i.test(nilai) ? nilai : `Kelas ${nilai}`;
}

// ortu_siswa.hubungan hampir selalu berisi nilai generik "ortu" (lihat
// src/lib/ortu.ts); tampilkan dalam bahasa yang wajar bagi orang tua.
export function labelHubungan(hubungan: string | null | undefined): string {
  const nilai = (hubungan ?? "").trim().toLowerCase();
  if (!nilai) return "";
  if (nilai === "ortu") return "Orang tua";
  return nilai.charAt(0).toUpperCase() + nilai.slice(1);
}

export interface PortalAnak {
  id: string;
  nama: string;
  nis: string | null;
  /** Nama kelas aktif, atau null bila belum ada. */
  kelas: string | null;
}

export interface BarisPortalAnak {
  siswa: {
    id: string; nama: string | null; nis: string | null;
    kelas_siswa?: Array<{ aktif: boolean | null; kelas: { nama: string | null } | null }> | null;
  } | null;
}

export function petaPortalAnak(rows: readonly BarisPortalAnak[]): PortalAnak[] {
  return rows
    .map((r) => r.siswa)
    .filter((s): s is NonNullable<BarisPortalAnak["siswa"]> => !!s)
    .map((s) => ({
      id: s.id,
      nama: s.nama?.trim() || "-",
      nis: s.nis ?? null,
      kelas: s.kelas_siswa?.find((k) => k.aktif)?.kelas?.nama?.trim() || null,
    }));
}

