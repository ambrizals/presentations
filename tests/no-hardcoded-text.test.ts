import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Semua teks yang dilihat pengguna harus lewat i18n (src/i18n/locales). Tes ini menandai literal
// berbahasa Indonesia yang tertinggal di kode. Berkas ini di luar src/ karena memakai modul Node.
const ROOT = process.cwd();

const INDONESIAN =
  /\b(Hapus|Batal|Simpan|Tutup|Pengaturan|Presentasi|presentasi|Percakapan|percakapan|Gagal|gagal|tidak|Tidak|dengan|untuk|yang|sudah|belum|Belum|Pilih|pilih|Tambah|tambah|Buat|buat|Ubah|ubah|Kirim|Muat|Ganti|Tulis|Minta|Jelaskan|Ukuran|Warna|Gambar|Judul|Teks|Tombol|Daftar|Riwayat|Pulihkan|Berkas|berkas|Elemen|elemen|Pesan|pesan|Konteks|konteks|Bahasa|Tema|Animasi|Sisipkan|Lihat|Naik|Turun|Duplikat|Kembali|Coba|Memuat|Menyimpan|Mengedit|Tersimpan)\b/;

/** Pengecualian yang disengaja: pemetaan judul lama (Indonesia) ke token. */
const ALLOWED = new Set(["src/lib/threadTitle.ts"]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "locales" ? [] : sources(p);
    return /\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

/** Teks statis yang memang boleh ada di template: nama berkas, simbol tipografi, label huruf. */
const STATIC_OK = new Set(["index.html", "meta.json", "B", "I", "U", "S", "M", "L", "XL", "px", ":root", "kilo-auto/free"]);

/** Teks statis (di luar {{ }}) di blok <template> sebuah SFC: simpul teks dan atribut title/aria-label/placeholder/alt/label. */
function staticTemplateText(source: string): string[] {
  const start = source.indexOf("<template>");
  const end = source.lastIndexOf("</template>");
  if (start < 0 || end < 0) return [];
  const tpl = source
    .slice(start + "<template>".length, end)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "");

  const found: string[] = [];
  let text = "";
  const flush = () => {
    const t = text.replace(/&\w+;/g, "").trim();
    if (/[A-Za-z]{2,}/.test(t) && !STATIC_OK.has(t)) found.push(t);
    text = "";
  };
  // Mesin keadaan kecil: tanda `>` di dalam nilai atribut (mis. `=>`) tidak mengakhiri tag.
  for (let i = 0; i < tpl.length; i++) {
    const ch = tpl[i];
    if (ch !== "<") {
      text += ch;
      continue;
    }
    flush();
    let quote = "";
    let j = i + 1;
    for (; j < tpl.length; j++) {
      const c = tpl[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    const tag = tpl.slice(i, j + 1);
    for (const m of tag.matchAll(/\s(title|aria-label|placeholder|alt|label)="([^"]*)"/g)) {
      if (/[A-Za-z]{2,}/.test(m[2])) found.push(`${m[1]}="${m[2]}"`);
    }
    i = j;
  }
  flush();
  return found;
}

describe("no static text in templates (any language)", () => {
  it("every visible string in a .vue template comes from i18n", () => {
    const offenders: string[] = [];
    for (const file of sources(join(ROOT, "src")).filter((f) => f.endsWith(".vue"))) {
      for (const text of staticTemplateText(readFileSync(file, "utf8"))) offenders.push(`${file.replace(ROOT + "/", "")}: ${text.slice(0, 80)}`);
    }
    expect(offenders).toEqual([]);
  });
});

describe("no hard-coded Indonesian UI text", () => {
  it("src/ only contains user-facing text through i18n", () => {
    const offenders: string[] = [];
    for (const file of sources(join(ROOT, "src"))) {
      const rel = file.replace(ROOT + "/", "");
      if (ALLOWED.has(rel)) continue;
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        let c = line.replace(/\/\*.*?\*\//g, "").replace(/<!--.*?-->/g, "").replace(/(^|\s)\/\/.*$/, "");
        if (c.trim().startsWith("*")) return;
        const literals = [...c.matchAll(/"([^"\n]*)"|`([^`\n]*)`|'([^'\n]*)'|>([^<>{}\n]+)</g)].map((m) => m.slice(1).join("")).join(" ");
        if (INDONESIAN.test(literals)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 110)}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
