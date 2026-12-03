// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-layout.mjs
import { launch, MOCK } from "./cdp.mjs";
import fs from "node:fs";
import { dir, deckFile } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const w = () => c.eval(`Math.round(document.querySelector('.pane.side').getBoundingClientRect().width)`);
try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(3500);
  ok("awal: panel chat terbuka", (await w()) === 300, await w());
  ok("chat tampak, slide tersembunyi", await c.eval(`getComputedStyle(document.querySelector('.sidebody:nth-child(1)')).display !== 'none' && getComputedStyle(document.querySelector('.sidebody:nth-child(2)')).display === 'none'`));
  await c.eval(`document.querySelector('.activity button[aria-label="Slide"]').click()`); await c.sleep(2500);
  ok("klik Slide: panel tetap terbuka", (await w()) === 300);
  ok("slide tampak, chat tersembunyi", await c.eval(`getComputedStyle(document.querySelector('.sidebody:nth-child(2)')).display !== 'none' && getComputedStyle(document.querySelector('.sidebody:nth-child(1)')).display === 'none'`));
  ok("jumlah thumbnail = jumlah slide di berkas", (await c.eval(`document.querySelectorAll('.rail .item').length`)) === (fs.readFileSync(deckFile(), "utf8").match(/<section class="slide/g) || []).length, await c.eval(`document.querySelectorAll('.rail .item').length`));
  ok("judul slide 1 berspasi", (await c.eval(`document.querySelector('.rail .item .title').innerText`)) === "Belajar Variabel!", await c.eval(`document.querySelector('.rail .item .title').innerText`));
  // klik thumbnail slide 3 => preview lompat
  await c.eval(`document.querySelectorAll('.rail .item')[2].dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientY:300}))`);
  await c.eval(`window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))`); await c.sleep(900);
  ok("klik thumbnail menandai slide aktif", await c.eval(`document.querySelectorAll('.rail .item')[2].classList.contains('on')`));
  await c.eval(`document.querySelector('.activity button[aria-label="Slide"]').click()`); await c.sleep(500);
  ok("klik ikon aktif: panel terlipat", (await w()) === 0, await w());
  const pv = await c.eval(`Math.round(document.querySelector('.preview').getBoundingClientRect().width)`);
  await c.shot(dir + "/layout-collapsed.png");
  await c.eval(`document.querySelector('.activity button[aria-label="Asisten AI"]').click()`); await c.sleep(500);
  ok("klik ikon lain: panel terbuka kembali", (await w()) === 300 && (await c.eval(`document.querySelector('.preview').getBoundingClientRect().width`)) < pv);
  // persist
  await c.eval(`document.querySelector('.activity button[aria-label="Asisten AI"]').click()`); await c.sleep(300);
  await c.send("Page.reload"); await c.sleep(3500);
  ok("kondisi terlipat diingat setelah reload", (await w()) === 0, await w());
  // seret splitter (event pointer sintetis: CDP tidak mengirim gerakan perantara untuk seretan)
  await c.eval(`document.querySelector('.activity button[aria-label="Asisten AI"]').click()`); await c.sleep(400);
  const pe = (target, type, x) => c.eval(`${target}.dispatchEvent(new PointerEvent('${type}', { clientX: ${x}, clientY: 400, bubbles: true, cancelable: true, button: 0 }))`);
  await pe(`document.querySelector('.split')`, "pointerdown", 348);
  ok("seret: kelas dragging aktif (iframe tidak menelan event)", await c.eval(`document.querySelector('.studio').classList.contains('dragging')`));
  await pe("window", "pointermove", 428); await c.sleep(100);
  ok("seret +80px melebarkan panel", (await w()) === 380, await w());
  await pe("window", "pointermove", 100); await c.sleep(100);
  ok("batas minimum 240px", (await w()) === 240, await w());
  await pe("window", "pointermove", 1400); await c.sleep(100);
  ok("batas maksimum 50% lebar jendela", (await w()) === 720, await w());
  await pe("window", "pointerup", 1400); await c.sleep(100);
  ok("lepas: dragging mati", !(await c.eval(`document.querySelector('.studio').classList.contains('dragging')`)));
  ok("tanpa galat konsol", c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).join("|"));
  console.log(res.join("\n"));
} finally { c.close(); }
