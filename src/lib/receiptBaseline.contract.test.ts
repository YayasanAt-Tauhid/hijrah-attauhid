import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// html2canvas mengukur garis dasar huruf dengan <img> 1x1 berisi SMALL_IMAGE
// yang diberi vertical-align: baseline. Preflight Tailwind (img { display: block })
// memindahkan gambar itu ke baris baru, sehingga semua teks kwitansi PDF portal
// tergambar terlalu rendah dan tertimpa garis tabel. index.css harus
// mengembalikan gambar pengukur itu menjadi inline.
const require = createRequire(import.meta.url);
const html2canvasSource = readFileSync(require.resolve("html2canvas/dist/html2canvas.esm.js"), "utf8");
const indexCss = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

describe("kwitansi PDF: pengukur baseline html2canvas", () => {
  const smallImage = /SMALL_IMAGE = '([^']+)'/.exec(html2canvasSource)?.[1];

  it("html2canvas masih memakai gambar pengukur yang dikenal", () => {
    expect(smallImage).toMatch(/^data:image\/gif;base64,/);
  });

  it("index.css membuat gambar pengukur itu inline, hanya untuk gambar itu", () => {
    expect(indexCss).toContain(`img[src="${smallImage}"]`);
    const rule = indexCss.slice(indexCss.indexOf(`img[src="${smallImage}"]`));
    expect(rule.slice(0, rule.indexOf("}"))).toMatch(/display:\s*inline\s*!important/);
  });
});
