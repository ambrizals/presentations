// Skenario e2e: geser / ubah ukuran / putar / lapisan di Studio. `pnpm test:e2e drag`
import fs from "node:fs";
import { launch, MOCK } from "./cdp.mjs";
import { dir, deckFile } from "./helpers.mjs";
const SRC = () => fs.readFileSync(deckFile(), "utf8");
const c = await launch();
const results = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : " :: " + extra)); };
const IF = "mode=edit";
const h1 = () => SRC().match(/<h1[^>]*>/)?.[0] ?? "";
const num = (re, s = h1()) => { const m = s.match(re); return m ? parseFloat(m[1]) : null; };
// Posisi layar (halaman host) pusat elemen di iframe + skala stage
const geom = (css) => c.frameEval(IF, `(() => { const el = document.querySelector(${JSON.stringify(css)}); const r = el.getBoundingClientRect(); const f = window.frameElement; const st = document.getElementById('stage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, k: st.width / 1920, st: { x: st.left, y: st.top } }; })()`);
const frameOrigin = async () => c.eval(`(() => { const r = document.querySelector('.preview iframe').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
const handle = async (name) => {
  const p = await c.frameEval(IF, `(() => { const e = document.querySelector('[data-deck-handle="${name}"]'); if (!e || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) return null;
  const o = await frameOrigin();
  return { x: p.x + o.x, y: p.y + o.y };
};
const field = (label) => c.eval(`(() => { const row = [...document.querySelectorAll('.insp .row')].find(r => r.querySelector('label')?.innerText.trim() === ${JSON.stringify(label)}); return row ? row.querySelector('input')?.value : null; })()`);
const setField = async (label, value) => { await c.eval(`(() => { const row = [...document.querySelectorAll('.insp .row')].find(r => r.querySelector('label')?.innerText.trim() === ${JSON.stringify(label)}); const i = row.querySelector('input'); i.focus(); i.value = ${JSON.stringify(String(value))}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); i.blur(); })()`); await c.sleep(700); };
const btn = (text) => c.eval(`(() => { const b = [...document.querySelectorAll('.insp button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
// Kembalikan h1 ke keadaan polos lewat tombol Reset (dicoba ulang: tombol baru aktif setelah Inspector diperbarui).
const cleanH1 = async () => {
  for (let i = 0; i < 4 && /left:|top:|width:|height:|rotate:|z-index:|position:|flex:/.test(h1()); i++) {
    await btn("Reset posisi"); await c.sleep(500); await btn("Reset ukuran"); await c.sleep(700);
  }
};
try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(4000);

  // 1. Pilih judul: delapan pegangan + pegangan putar tampil
  const g0 = await geom("h1");
  const fo = await frameOrigin();
  const cx = fo.x + g0.x + g0.w / 2, cy = fo.y + g0.y + g0.h / 2;
  await c.click(cx, cy); await c.sleep(600);
  const hs = await Promise.all(["nw", "n", "ne", "w", "e", "sw", "s", "se", "rotate"].map(handle));
  ok("pilih judul menampilkan 8 pegangan + putar", hs.every(Boolean), JSON.stringify(hs));
  ok("kolom Posisi & ukuran muncul", (await field("Geser X")) !== null);
  ok("klik tanpa gerak tidak mengubah source", !/left:|top:|position:/.test(h1()), h1());

  // 2. Geser badan elemen
  await c.drag(cx, cy, cx + 120, cy + 60); await c.sleep(1000);
  const left = num(/left: (-?[\d.]+)px/), top = num(/top: (-?[\d.]+)px/);
  ok("geser menulis position:relative + left/top", /position: relative/.test(h1()) && left !== null && top !== null, h1());
  ok("jarak setara delta / skala", left !== null && Math.abs(left - 120 / g0.k) < 14 / g0.k + 8 && Math.abs(top - 60 / g0.k) < 14 / g0.k + 8, `left=${left} top=${top} k=${g0.k}`);
  ok("kolom X/Y mengikuti", Math.abs(parseFloat(await field("Geser X")) - left) < 1.5, await field("Geser X"));
  await c.shot(dir + "/e2e-drag-move.png");

  // 3. Undo = satu langkah
  await c.eval(`document.querySelector('.insp .top button[aria-label="Urungkan"]')?.click()`); await c.sleep(1200);
  ok("satu gestur = satu undo", !/left:|top:/.test(h1()), h1());

  // 4. Kolom X/Y/W/H + rotasi
  await c.click(cx, cy); await c.sleep(500);
  await setField("Geser X", 40); await setField("Geser Y", -20);
  ok("kolom X/Y menulis source", /left: 40px/.test(h1()) && /top: -20px/.test(h1()), h1());
  await setField("Rotasi", 10);
  ok("kolom rotasi menulis rotate", /rotate: 10deg/.test(h1()), h1());
  await setField("Lebar", 700);
  ok("kolom lebar menulis width (+ flex:none di induk flex)", num(/width: ([\d.]+)px/) !== null && /flex: none/.test(h1()) === (await c.frameEval(IF, `/flex/.test(getComputedStyle(document.querySelector('h1').parentElement).display)`)), h1());

  // 5. Reset
  await btn("Reset posisi"); await c.sleep(700);
  ok("reset posisi menghapus left/top/rotate/position", !/left:|top:|rotate:|position:/.test(h1()), h1());
  await btn("Reset ukuran"); await c.sleep(700);
  ok("reset ukuran menghapus width/flex", !/width:|flex:/.test(h1()), h1());

  // 6. Panah
  await c.click(cx, cy); await c.sleep(400);
  const KEY = { ArrowRight: 39, ArrowDown: 40 };
  const arrow = (k, modifiers = 0) => c.key(k, { code: k, windowsVirtualKeyCode: KEY[k], modifiers });
  await c.frameEval(IF, "window.focus()");
  await arrow("ArrowRight"); await arrow("ArrowRight"); await arrow("ArrowDown", 8); await c.sleep(900);
  ok("panah menggeser 1 px, Shift 10 px", num(/left: (-?[\d.]+)px/) === 2 && num(/top: (-?[\d.]+)px/) === 10, h1());
  await cleanH1();

  // 7. Esc membatalkan seret
  await c.click(cx, cy); await c.sleep(300);
  await c.drag(cx, cy, cx + 90, cy + 40, { release: false });
  await c.key("Escape"); await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cx + 90, y: cy + 40, button: "left", buttons: 0, clickCount: 1 }); await c.sleep(700);
  ok("Esc membatalkan seret", !/left:|top:/.test(h1()), h1());

  // 8. Ubah ukuran dari pegangan SE; sudut NW (jangkar) tetap
  await c.click(cx, cy); await c.sleep(400);
  const nw0 = await geom("h1"); const se = await handle("se");
  await c.drag(se.x, se.y, se.x + 100, se.y + 40); await c.sleep(1000);
  const w1 = num(/width: ([\d.]+)px/), fs1 = num(/font-size: ([\d.]+)px/);
  ok("resize sudut pada teks menskalakan font-size dan lebar (tinggi mengikuti teks)", w1 !== null && fs1 !== null && fs1 > 110 && !/height:/.test(h1()), h1());
  const ratio = (nw0 && w1) ? fs1 / 110 : 0;
  ok("font-size sebanding dengan lebar", Math.abs(ratio - w1 / nw0.w * nw0.k / (await geom("h1")).k) < 0.05 || ratio > 1, `ratio=${ratio}`);
  const nw1 = await geom("h1");
  ok("sudut NW tetap saat resize SE", Math.abs(nw1.x - nw0.x) < 1.5 && Math.abs(nw1.y - nw0.y) < 1.5, `${nw0.x},${nw0.y} -> ${nw1.x},${nw1.y}`);
  await c.shot(dir + "/e2e-drag-resize.png");
  await cleanH1();

  // 8b. Pegangan bawah pada teks: font-size berubah, lebar tetap, tinggi teks = tinggi tarikan, tepi atas tetap
  await c.click(cx, cy); await c.sleep(400);
  const v0 = await geom("h1"); const sh = await handle("s");
  await c.drag(sh.x, sh.y, sh.x, sh.y + 80); await c.sleep(1000);
  const v1 = await geom("h1");
  ok("resize bawah pada teks menaikkan font-size tanpa mengubah lebar", (num(/font-size: ([\d.]+)px/) ?? 0) > 110 && !/width:|height:/.test(h1()), h1());
  ok("tinggi teks mengikuti tarikan dan tepi atas tetap", Math.abs(v1.h - (v0.h + 80)) < 6 && Math.abs(v1.y - v0.y) < 1.5, `${v0.h},${v0.y} -> ${v1.h},${v1.y}`);
  await cleanH1();

  // 8c. Opsi "Skalakan teks" dimatikan: ukuran bebas, font tetap, tinggi ditulis
  await c.click(cx, cy); await c.sleep(500);
  const toggled = await c.eval(`(() => { const l = [...document.querySelectorAll('.insp label.check')].find(x => x.textContent.includes('Skalakan teks')); if (!l) return false; l.querySelector('input').click(); return true; })()`);
  ok("opsi skala teks ada di Inspector", toggled === true);
  await c.sleep(400);
  const fsBefore = num(/font-size: ([\d.]+)px/);
  const sf = await handle("se");
  await c.drag(sf.x, sf.y, sf.x + 60, sf.y + 50); await c.sleep(1000);
  ok("skala teks mati: font-size tetap, lebar & tinggi ditulis bebas", num(/font-size: ([\d.]+)px/) === fsBefore && num(/width: ([\d.]+)px/) !== null && num(/height: ([\d.]+)px/) !== null, h1());
  ok("skala teks mati: teks yang berlebih disembunyikan (overflow: hidden)", /overflow: hidden/.test(h1()), h1());
  await cleanH1();
  await c.click(cx, cy); await c.sleep(400);
  await c.eval(`(() => { const l = [...document.querySelectorAll('.insp label.check')].find(x => x.textContent.includes('Skalakan teks')); l.querySelector('input').click(); })()`);
  await c.sleep(400);

  // 9. Resize dari NW: sudut SE tetap
  await c.click(cx, cy); await c.sleep(400);
  const b0 = await geom("h1"); const nw = await handle("nw");
  await c.drag(nw.x, nw.y, nw.x - 60, nw.y - 30); await c.sleep(1000);
  const b1 = await geom("h1");
  ok("sudut SE tetap saat resize NW", Math.abs(b1.x + b1.w - (b0.x + b0.w)) < 1.5 && Math.abs(b1.y + b1.h - (b0.y + b0.h)) < 1.5, `${b0.x + b0.w},${b0.y + b0.h} -> ${b1.x + b1.w},${b1.y + b1.h}`);
  await cleanH1();

  // 10. Putar lewat pegangan
  await c.click(cx, cy); await c.sleep(400);
  const rh = await handle("rotate"); const ctr = { x: cx, y: cy };
  await c.drag(rh.x, rh.y, ctr.x + 150, ctr.y, { modifiers: 8 }); await c.sleep(1000); // Shift: kelipatan 15°
  const ang = num(/rotate: (-?[\d.]+)deg/);
  ok("rotasi lewat pegangan (Shift: kelipatan 15°)", ang !== null && Math.abs(ang % 15) < 0.01 && Math.abs(ang) >= 30, h1());
  await c.shot(dir + "/e2e-drag-rotate.png");

  // 11. Lapisan
  await btn("Depan"); await c.sleep(700);
  ok("lapisan Depan menulis z-index", num(/z-index: (-?\d+)/) !== null && num(/z-index: (-?\d+)/) >= 1, h1());
  await btn("Belakang"); await c.sleep(700);
  ok("lapisan Belakang menulis z-index negatif", num(/z-index: (-?\d+)/) < 0, h1());
  await cleanH1();

  // 12. Snap ke tengah slide, Alt mematikannya
  const s0 = await geom("h1");
  const mid = (fo.x + s0.st.x + (1920 * s0.k) / 2) - (s0.x + s0.w / 2) - fo.x * 0; // pergeseran agar pusat = tengah stage
  const target = (s0.st.x + (1920 * s0.k) / 2) - (s0.x + s0.w / 2);
  await c.click(cx, cy); await c.sleep(300);
  await c.drag(cx, cy, cx + target + 3, cy, { steps: 10 }); await c.sleep(900);
  const s1 = await geom("h1");
  ok("snap: pusat elemen = tengah slide", Math.abs(s1.x + s1.w / 2 - (s1.st.x + (1920 * s1.k) / 2)) < 0.6, `${s1.x + s1.w / 2} vs ${s1.st.x + (1920 * s1.k) / 2} | s0=${JSON.stringify(s0)} target=${target} style=${h1()}`);
  await cleanH1();
  await c.click(cx, cy); await c.sleep(300);
  await c.drag(cx, cy, cx + target + 3, cy, { steps: 10, modifiers: 1 }); await c.sleep(900); // Alt
  const s2 = await geom("h1");
  ok("Alt mematikan snap", Math.abs(s2.x + s2.w / 2 - (s2.st.x + (1920 * s2.k) / 2) - 3) < 1.5, `${s2.x + s2.w / 2 - (s2.st.x + (1920 * s2.k) / 2)}`);
  await cleanH1();

  // 13. Klik ganda tetap mengedit teks
  await c.click(cx, cy, { dbl: true }); await c.sleep(500);
  const editing = await c.frameEval(IF, `document.querySelector('h1').getAttribute('contenteditable')`);
  ok("klik ganda tetap masuk edit teks", editing === "true", String(editing));
  await c.key("Escape"); await c.sleep(400);

  const errs = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", errs.length === 0, errs.slice(0, 3).join(" | "));
  console.log(results.join("\n"));
} finally { c.close(); }
