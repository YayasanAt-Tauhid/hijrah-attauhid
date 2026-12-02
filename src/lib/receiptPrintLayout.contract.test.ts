import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const readRepoFile = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const css = readRepoFile('src/index.css')
const branding = readRepoFile('src/lib/branding.ts')
const single = readRepoFile('src/components/shared/PrintKuitansi.tsx')
const combined = readRepoFile('src/components/shared/PrintKuitansiGabungan.tsx')
const selector = readRepoFile('src/components/shared/ReceiptOrientationSelect.tsx')
const cashier = readRepoFile('src/pages/keuangan/InputPembayaran.tsx')
const spmb = readRepoFile('src/pages/keuangan/PembayaranPMB.tsx')
const recap = readRepoFile('src/pages/keuangan/RekapKasirSaya.tsx')
const tagihan = readRepoFile('src/components/shared/PrintTagihan.tsx')

describe('receipt print layout contract', () => {
  it('supports landscape and portrait continuous-form page sizes with safe printable widths', () => {
    expect(css).toContain('@page kuitansi-landscape')
    expect(css).toContain('size: 241mm 140mm')
    expect(css).toContain('@page kuitansi-portrait')
    expect(css).toContain('size: 140mm 241mm')
    expect(css).toContain('width: 201mm !important')
    expect(css).toContain('width: 120mm !important')
    expect(single).toContain('data-print-orientation={orientation}')
    expect(combined).toContain('data-print-orientation={orientation}')
  })


  it('defaults to landscape and exposes an orientation selector on receipt print flows', () => {
    expect(single).toContain('orientation = "landscape"')
    expect(combined).toContain('orientation = "landscape"')
    expect(selector).toContain('Landscape — disarankan')
    expect(selector).toContain('<SelectItem value="portrait">Portrait</SelectItem>')
    expect(cashier).toContain('<ReceiptOrientationSelect')
    expect(spmb).toContain('<ReceiptOrientationSelect')
    expect(recap).toContain('<ReceiptOrientationSelect')
  })

  it('uses the official vertical foundation logo for printed receipts', () => {
    expect(branding).toContain('YAYASAN_PRINT_LOGO_URL = "/branding/yayasan-at-tauhid.png"')
    expect(single).toContain('src={YAYASAN_PRINT_LOGO_URL}')
    expect(combined).toContain('src={YAYASAN_PRINT_LOGO_URL}')
  })

  // Kwitansi 10 item (SPP satu tahun + seragam) harus muat dalam setengah lembar
  // 9.5 x 5.5 inci. Sebelumnya footer terlempar ke setengah lembar kedua karena
  // nomor bukti, baris Lembaga, dan Terbilang masing-masing memakan satu baris sendiri.
  it('packs header, identity and total rows so a 10-item receipt fits one half sheet', () => {
    for (const source of [single, combined]) {
      // nomor bukti ikut di kotak judul, bukan baris tersendiri
      expect(source).toContain('data-receipt-number')
      // Kelas dan Lembaga digabung dalam satu baris identitas (3 baris, bukan 4)
      expect(source).toContain('Kelas / Lembaga')
      expect(source).not.toMatch(/>Lembaga<\/td>/)
      // Terbilang berada di baris JUMLAH
      expect(source).toContain('data-receipt-terbilang')
    }
  })

  it('keeps the existing receipt font sizes while tightening receipt spacing', () => {
    expect(single).toContain('text-[12pt] leading-[1.15]')
    expect(combined).toContain('text-[12pt] leading-[1.15]')
    expect(single).toContain('text-[12.5pt]')
    expect(combined).toContain('text-[12.5pt]')
  })

  // Cetak Tagihan di kasir harus memakai kertas continuous form & logo yang sama
  // dengan kwitansi; sebelumnya jatuh ke @page bawaan A4 portrait dan logo aplikasi.
  it('prints student bills on the same paper size, font and logo as receipts', () => {
    expect(tagihan).toContain('data-print-orientation={orientation}')
    expect(tagihan).toContain('orientation = "landscape"')
    expect(tagihan).toContain('receipt-compact')
    expect(tagihan).toContain('src={YAYASAN_PRINT_LOGO_URL}')
    expect(tagihan).not.toContain('YAYASAN_LOGO_URL')
    expect(tagihan).toContain('"Times New Roman", Times, serif')
    expect(tagihan).toContain('text-[12pt] leading-[1.15]')
    expect(cashier).toMatch(/<PrintTagihan[\s\S]*?orientation=\{kuitansiOrientation\}/)
    expect(cashier).toContain('id="kuitansi-orientation-tagihan"')
  })
})
