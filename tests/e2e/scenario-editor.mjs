// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-editor.mjs
import fs from "node:fs";
import { launch, MOCK } from "./cdp.mjs";
import { dir, api, deckFile } from "./helpers.mjs";
const SRC = () => fs.readFileSync(deckFile(), "utf8");
const c = await launch();
const results = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : " :: " + extra)); };
const clickBtn = (sel, text) => c.eval(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim()===${JSON.stringify(text)}); if(!b) return false; b.click(); return true; })()`);
const insp = () => c.eval(`document.querySelector('.selhead')?.innerText ?? ''`);
try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(4000);

  // 1. pilih judul
  await c.click(640, 410); await c.sleep(600);
  ok("pilih judul", (await insp()).startsWith("Teks"), await insp());

  // 2. warna: klik swatch merah
  const sw = await c.eval(`(() => { const b=[...document.querySelectorAll('.insp .sw button')].find(x=>x.title==='#ef4444'); if(!b) return false; b.click(); return true; })()`);
  await c.sleep(900);
  ok("warna ke source", sw && /<h1[^>]*style="[^"]*color: #ef4444/.test(SRC()), SRC().match(/<h1[^>]*>/)?.[0]);

  // 3. rata tengah
  await c.eval(`document.querySelector('.insp button[aria-label="Tengah"]')?.click()`); await c.sleep(900);
  ok("rata tengah ke source", /<h1[^>]*text-align: center/.test(SRC()));

  // 4. font family via menu
  await c.eval(`document.querySelector('.insp .sel.field')?.click()`); await c.sleep(300);
  const fontPick = await c.eval(`(() => { const li=[...document.querySelectorAll('.menu li')].find(x=>x.innerText.includes('Serif')); if(!li) return false; li.click(); return true; })()`);
  await c.sleep(900);
  ok("font family ke source", fontPick && /<h1[^>]*font-family: Georgia/.test(SRC()), SRC().match(/<h1[^>]*>/)?.[0]);
  await c.shot(dir + "/e2e-style.png");

  // 5. animasi: ganti jenis
  await c.eval(`[...document.querySelectorAll('.insp .sel.field')].find(b=>b.innerText.includes('Naik'))?.click()`); await c.sleep(300);
  await c.eval(`[...document.querySelectorAll('.menu li')].find(x=>x.innerText.includes('Zoom'))?.click()`); await c.sleep(900);
  ok("animasi ke source", /<h1[^>]*data-anim="zoom"/.test(SRC()));

  // 6. edit teks langsung: dblclick + ketik
  await c.click(640, 410, { dbl: true }); await c.sleep(500);
  await c.eval(`document.activeElement && document.activeElement.tagName`);
  await c.insertText("Halo Dunia"); await c.sleep(300);
  await c.click(560, 700); await c.sleep(1200); // klik area kosong: menyimpan teks
  ok("edit teks ke source", /<h1[^>]*>Halo Dunia<\/h1>/.test(SRC()), SRC().match(/<h1[^>]*>[^<]*<?[^>]*>/)?.[0]);
  await c.shot(dir + "/e2e-text.png");

  // 7. undo
  await c.eval(`document.querySelector('.insp .top button[aria-label="Urungkan"]')?.click()`); await c.sleep(1500);
  ok("undo mengembalikan teks", /Belajar<br>Variabel!/.test(SRC()) || !/Halo Dunia/.test(SRC()));

  // 8. tema: ganti aksen
  await clickBtn(".insp .top button", "Tema"); await c.sleep(300);
  const themeInfo = await c.eval(`[...document.querySelectorAll('.insp .row label')].map(l=>l.innerText).join(',')`);
  ok("tab tema berisi variabel", themeInfo.length > 0, themeInfo);
  await c.eval(`(() => { const row=[...document.querySelectorAll('.insp .row')][0]; row?.querySelector('.sw button:nth-child(3)')?.click(); })()`); await c.sleep(900);

  // 9. sisipkan teks
  await c.eval(`document.querySelector('.insert button[aria-label="Teks"]').click()`); await c.sleep(2000);
  ok("sisip teks ke source", /Tulis teks di sini\./.test(SRC()));
  ok("elemen baru terpilih setelah reload", (await insp()).startsWith("Teks"), await insp());

  // 10. slide: tambah, duplikat, hapus
  const before = (SRC().match(/<section class="slide/g) || []).length;
  await clickBtn(".rail .add", "+ Slide"); await c.sleep(300);
  await c.eval(`document.querySelector('.rail .layouts button')?.click()`); await c.sleep(2000);
  ok("tambah slide", (SRC().match(/<section class="slide/g) || []).length === before + 1);
  await c.eval(`document.querySelectorAll('.rail .item')[1]?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))`);
  await c.eval(`document.querySelectorAll('.rail .item')[1]?.querySelector('.acts button[aria-label="Duplikat slide"]')?.click()`); await c.sleep(2000);
  ok("duplikat slide", (SRC().match(/<section class="slide/g) || []).length === before + 2);
  await c.eval(`document.querySelectorAll('.rail .item')[1]?.querySelector('.acts button[aria-label="Hapus slide"]')?.click()`); await c.sleep(2000);
  ok("hapus slide", (SRC().match(/<section class="slide/g) || []).length === before + 1);

  // 11. mode Lihat
  await clickBtn(".preview .seg button", "Lihat"); await c.sleep(2000);
  const viewSrc = await c.eval(`[...document.querySelectorAll('.preview iframe')].map(f=>f.src).join('')`);
  ok("mode lihat memuat tanpa ?mode=edit", !viewSrc.includes("mode=edit"), viewSrc);
  await c.shot(dir + "/e2e-end.png");
  const errs = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", errs.length === 0, errs.slice(0, 3).join(" | "));
  console.log(results.join("\n"));
  console.log("dialogs:", c.logs.filter((l) => l.startsWith("[dialog]")).join(" | "));
} finally { c.close(); }
