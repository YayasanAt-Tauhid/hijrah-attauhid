# Rancangan: Modul Laundry di Hijrah At-Tauhid

Tanggal: 4 Desember 2026. Status: disetujui untuk dibangun dan diuji di clone-app
(keputusan pengguna 4 Des 2026, "Ya, mulai di clone-app"). Produksi belum disentuh.

## Latar

Aplikasi Laundry At-Tauhid (repo `YayasanAt-Tauhid/Laundry-AtTauhid`) berjalan terpisah:
Vite SPA + Supabase "Production Laundry". Pengguna ingin Laundry menjadi bagian Hijrah
supaya siswa, orang tua, pembayaran, dan pembukuan tidak terpisah lagi.

Data Laundry per 4 Des 2026 (baca saja): 160 siswa aktif, 7.179 order
(10 Jun 2024 sampai 30 Nov 2026), 628 order belum lunas, 3 mitra, saldo Wadiah
Rp9.675.874 milik 102 siswa. Dari 160 NIK siswa Laundry, 116 cocok tepat satu siswa
Hijrah; 44 tidak cocok (9 NIK tidak 16 digit).

## Keputusan utama

1. **Satu basis data.** Tabel Laundry dibuat di basis data Hijrah (Rustbase) dengan
   awalan `laundry_`. Nama kolom mengikuti aplikasi lama (bahasa Inggris) supaya impor
   data 1:1 dan logika lama yang sudah teruji (bagi hasil, Wadiah, setoran mitra) bisa
   dipindahkan dengan perubahan sekecil mungkin. Kolom `legacy_id` menyimpan id lama.
2. **Siswa memakai `public.siswa`.** `laundry_orders.student_id` dan tabel Wadiah merujuk
   `siswa(id)`. Tabel `laundry_student_map` mencatat pasangan id siswa lama ke siswa
   Hijrah beserta cara pencocokannya (NIK otomatis atau manual oleh admin).
3. **Orang tua memakai Portal Hijrah.** Hak orang tua dicek lewat `is_ortu_of(auth.uid(), siswa_id)`
   (`ortu_siswa`), bukan `students.parent_id`. Halaman portal baru `/portal/laundry`.
4. **Peran baru** di `users_profile.role`: `laundry_petugas` (input order),
   `laundry_kasir` (terima pembayaran, setor Wadiah), `laundry_mitra` (setujui/tolak order
   miliknya). Ketiganya hanya bisa membuka `/laundry/...`. Pengelola Laundry (harga,
   mitra, pengaturan, setoran mitra, laporan) = `admin`, `bendahara`, `keuangan`.
5. **Bayar online lewat jalur Midtrans Hijrah.** Kode order `HAT-LDR-...` (tetap berawalan
   `HAT-` sehingga diterima endpoint notifikasi Hijrah), diproses cabang khusus Laundry.
   Nominal yang dijurnal = sisa tagihan order (tanpa biaya admin), sama seperti SPP.
6. **Semua perubahan uang lewat fungsi database atomik** (bayar kasir, setor Wadiah,
   bayar pakai Wadiah, pelunasan Midtrans, setoran mitra), bukan langkah-langkah di
   browser seperti aplikasi lama. Setiap fungsi menulis jurnal dalam transaksi yang sama.

## Jurnal otomatis

Berlaku hanya untuk transaksi pada/setelah `laundry_settings.journal_start_date`
(kosong = jurnal mati). Ini mencegah jurnal dobel dengan catatan manual bendahara
sebelum tanggal potong. Departemen: `laundry_settings.departemen_id` (bawaan MART ICT,
tempat bendahara mencatat laundry selama ini). Akun diatur di `pengaturan_akun`:

| kode_setting | Bawaan | Kegunaan |
|---|---|---|
| `laundry_pendapatan` | 4209 Pendapatan Laundry | pendapatan order |
| `laundry_titipan_wadiah` | 21xx baru "Titipan Wadiah Laundry" | saldo Wadiah (utang ke orang tua) |
| `laundry_kas` | 1205 Bank Laundry ICT | uang tunai/transfer yang diterima kasir laundry |
| `bank_midtrans` | 1210 Bank Midtrans (sudah ada) | pembayaran QRIS |
| `laundry_beban_mitra` | 5820 Beban Laundry Santri ICT | bagi hasil mitra |
| `laundry_sedekah` | 4209 (sama dengan pendapatan, dicatat sebagai pengurang) | potongan pembulatan |

Peristiwa:

- Setor Wadiah: Debit `laundry_kas`, Kredit `laundry_titipan_wadiah`.
- Bayar order di kasir: Debit `laundry_kas` (uang yang benar-benar masuk),
  Debit `laundry_titipan_wadiah` (Wadiah dipakai), Debit `laundry_pendapatan` (potongan
  pembulatan bila dibulatkan ke bawah), Kredit `laundry_pendapatan` (total order),
  Kredit `laundry_titipan_wadiah` (kembalian disimpan sebagai Wadiah).
- Bayar order pakai Wadiah dari portal: Debit titipan, Kredit pendapatan.
- Bayar order QRIS: Debit `bank_midtrans`, Debit titipan (bila sebagian pakai Wadiah),
  Kredit pendapatan.
- Setoran bagi hasil ke mitra: Debit `laundry_beban_mitra`, Kredit `laundry_kas`.
- Pembatalan setor Wadiah manual: jurnal balik.
- Saat go-live: satu jurnal penyesuaian memindahkan saldo Wadiah yang sudah tercatat
  sebagai pendapatan: Debit `laundry_pendapatan`, Kredit `laundry_titipan_wadiah`
  (dibuat manual oleh bendahara dengan angka dari laporan saldo Wadiah; tidak otomatis).

## Fitur tahap 1 (untuk uji di clone-app)

Staf (`/laundry`):
- Order: daftar + filter, input order per siswa, input massal, batalkan order belum dibayar.
- Mitra: setujui/tolak order (mitra hanya melihat order miliknya).
- Kasir: cari siswa, pilih tagihan, bayar tunai/transfer, pakai Wadiah, pembulatan
  ke kelipatan 500 (sisa jadi sedekah atau disimpan sebagai Wadiah), struk.
- Wadiah: saldo per siswa, riwayat, setor, batalkan setoran manual.
- Setoran mitra: hitung bagi hasil per periode dari order lunas, catat pembayaran.
- Laporan: pembayaran per periode dan metode, tunggakan per siswa/kelas.
- Pengaturan: harga per kategori, mitra, bagi hasil, pembulatan, tanggal mulai jurnal.

Portal orang tua (`/portal/laundry`): tagihan laundry per anak, saldo Wadiah,
bayar pakai Wadiah, bayar QRIS (Midtrans).

Tahap 2 (setelah tahap 1 dicoba): koreksi order lunas, pesan tunggakan WA,
cetak formulir tagihan, laporan lanjutan, impor data produksi dan penghentian
aplikasi lama.

## Pemindahan data

Skrip impor (`scripts/laundry-import/`) membaca ekspor JSON dari Supabase Laundry dan
menulis ke basis data tujuan dalam satu transaksi: harga, pengaturan, mitra, peta
siswa (NIK otomatis; sisanya tetap tercatat tanpa siswa Hijrah dan ordernya ditahan
sampai admin memetakan), order, saldo dan transaksi Wadiah, setoran mitra. Data lama
tidak dijurnal ulang (jurnal hanya mulai dari tanggal potong). Verifikasi: jumlah baris
dan total rupiah per status, saldo Wadiah per siswa sama persis.

Urutan: clone-app dulu (data salinan), staf dan bendahara mencoba, baru produksi dengan
konfirmasi eksplisit pengguna dan prosedur migrasi produksi (checksum, dry-run,
`--single-transaction`).

## Risiko

- 44 siswa tanpa pasangan NIK: ordernya tidak bisa ditagih di portal sampai dipetakan.
- Saldo Wadiah adalah uang titipan: wajib cocok per siswa.
- Pembayaran QRIS lama yang masih tertunda saat pindah: aplikasi lama dibekukan
  hanya-baca dan transaksi tertunda dicocokkan sebelum impor akhir.
- Akun staf/kasir/mitra dibuat ulang di Hijrah; orang tua memakai akun portal Hijrah.
