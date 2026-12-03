// Skenario e2e: diagram flowchart di Studio (tombol Diagram di dock, node, konektor, geser, hapus). `pnpm test:e2e flowchart`
import fs from "node:fs";
import { launch, MOCK } from "./cdp.mjs";
import { dir, deckFile } from "./helpers.mjs";
const SRC = () => fs.readFileSync(deckFile(), "utf8");
const c = await launch();
const results = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : " :: " + extra)); };
const IF = "mode=edit";
const count = (re) => (SRC().match(re) ?? []).length;
const node = (id) => SRC().match(new RegExp(`<div data-node="${id}"[^>]*>`))?.[0] ?? "";
const pathD = (from, to) => SRC().match(new RegExp(`data-from="${from}" data-to="${to}"[\\s\\S]*?<path d="([^"]+)"`))?.[1] ?? null;
const frameOrigin = () => c.eval(`(() => { const r = document.querySelector('.preview iframe').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
const center = async (id) => {
  const r = await c.frameEval(IF, `(() => { const b = document.querySelector('[data-node="${id}"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  const o = await frameOrigin();
  return { x: r.x + o.x, y: r.y + o.y };
};
const liveD = (from, to) => c.frameEval(IF, `document.querySelector('g[data-from="${from}"][data-to="${to}"] path')?.getAttribute('d') ?? null`);
const port = async (side) => {
  const p = await c.frameEval(IF, `(() => { const e = document.querySelector('[data-deck-port="${side}"]'); if (!e || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) return null;
  const o = await frameOrigin();
  return { x: p.x + o.x, y: p.y + o.y };
};
const dockBtn = (label) => c.eval(`(() => { const b = document.querySelector('.insert [aria-label="${label}"]'); if (!b || b.disabled) return false; b.click(); return true; })()`);
const addShape = async (label) => { await dockBtn("Diagram"); await c.sleep(300); await dockBtn(label); await c.sleep(1800); };
const inspHas = (text) => c.eval(`[...document.querySelectorAll('.insp h4, .insp .row label')].some(e => e.textContent.trim() === ${JSON.stringify(text)})`);
const pick = async (label) => { await c.eval(`(() => { const s = document.querySelector('.insp select'); const o = [...s.options].find(x => x.textContent.trim() === ${JSON.stringify(label)}); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await c.sleep(200); };
const inspBtn = (text) => c.eval(`(() => { const b = [...document.querySelectorAll('.insp button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(4000);

  // 1. Popover bentuk di dock
  await dockBtn("Diagram"); await c.sleep(300);
  const labels = await c.eval(`[...document.querySelectorAll('.insert .pop button')].map(b => b.getAttribute('aria-label')).join()`);
  ok("popover Diagram menampilkan 4 bentuk", labels === "Mulai / selesai,Proses,Keputusan,Status akhir", labels);
  await dockBtn("Mulai / selesai"); await c.sleep(1800);
  ok("bentuk pertama membuat wadah diagram + node n1", count(/data-flow(?!-)/g) === 1 && /data-shape="terminal"/.test(node("n1")), SRC().slice(0, 0) + node("n1"));
  ok("popover menutup setelah memilih", (await c.eval(`!document.querySelector('.insert .pop')`)) === true);
  ok("node baru terpilih: panel Koneksi tampil", await inspHas("Koneksi"));
  const anim = await c.frameEval(IF, `(() => { const a = document.querySelector('.slide [data-anim]'); return a ? getComputedStyle(a).animationName : 'none'; })()`);
  ok("mode edit mematikan animasi", anim === "none", String(anim));

  // 2. Bentuk berikutnya masuk ke diagram yang sama
  await addShape("Keputusan");
  await addShape("Status akhir");
  ok("bentuk lain ditambahkan ke wadah yang sama", count(/data-flow(?!-)/g) === 1 && count(/data-node="n\d+"/g) === 3, String(count(/data-node="n\d+"/g)));
  ok("id node unik n1..n3", ["n1", "n2", "n3"].every((id) => node(id)));
  await c.click((await center("n2")).x, (await center("n2")).y); await c.sleep(600);
  const decisionOutline = await inspHas("Garis tepi");
  await c.click((await center("n1")).x, (await center("n1")).y); await c.sleep(600);
  ok("node decision tanpa kolom Garis tepi, terminal punya", !decisionOutline && (await inspHas("Garis tepi")));

  // 3. Hubungkan n2 -> n3 dengan label (n3 terpilih; pilih n2 dulu)
  await c.click((await center("n2")).x, (await center("n2")).y); await c.sleep(600);
  await pick("Selesai");
  await c.eval(`(() => { const i = [...document.querySelectorAll('.insp .row')].find(r => r.querySelector('label')?.innerText.trim() === 'Label').querySelector('input'); i.value = 'Ya'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await inspBtn("Hubungkan"); await c.sleep(1800);
  ok("konektor n2→n3 ditulis dengan label", pathD("n2", "n3") !== null && /data-label="Ya"/.test(SRC()), SRC().slice(-600));
  ok("kepala panah polygon, tanpa marker/url()", /<polygon points=/.test(SRC()) && !/marker|url\(/.test(SRC().match(/<div data-flow[\s\S]*?<\/section>/)?.[0] ?? ""));

  // 4. Hubungkan n1 -> n2 dengan menarik titik hubung ke node lain
  await c.click((await center("n1")).x, (await center("n1")).y); await c.sleep(600);
  const pe = await port("e");
  ok("node terpilih menampilkan 4 titik hubung", (await Promise.all(["n", "e", "s", "w"].map(port))).every(Boolean));
  const t2 = await center("n2");
  await c.drag(pe.x, pe.y, t2.x, t2.y, { release: false }); await c.sleep(300);
  const rubber = await c.frameEval(IF, `(() => { const l = [...document.querySelectorAll('svg[data-deck-editor] line')][0]; return l ? { shown: getComputedStyle(l.ownerSVGElement).display !== 'none', x2: l.getAttribute('x2') } : null; })()`);
  ok("garis bantu tampil saat menarik", rubber && rubber.shown, JSON.stringify(rubber));
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: t2.x, y: t2.y, button: "left", buttons: 0, clickCount: 1 }); await c.sleep(1800);
  ok("tarik titik hubung ke node lain membuat konektor", pathD("n1", "n2") !== null);
  // tarik ke ruang kosong: tidak membuat apa pun
  await c.click((await center("n1")).x, (await center("n1")).y); await c.sleep(600);
  const pe2 = await port("e");
  const n0 = count(/data-from=/g);
  await c.drag(pe2.x, pe2.y, pe2.x, pe2.y + 260); await c.sleep(1200);
  ok("tarik ke ruang kosong tidak membuat konektor", count(/data-from=/g) === n0);
  // tarik ke diri sendiri: tidak membuat apa pun
  const pn = await port("n");
  const c1 = await center("n1");
  await c.drag(pn.x, pn.y, c1.x, c1.y); await c.sleep(1200);
  ok("tarik ke node yang sama tidak membuat konektor", count(/data-from=/g) === n0);

  // 5. Geser n2: panah ikut bergerak SAAT menyeret, tanpa memuat ulang preview; sumber ikut ditulis
  await c.frameEval(IF, `window.__marker = 1; 0`);
  const before = { d12: pathD("n1", "n2"), d23: pathD("n2", "n3"), node: node("n2") };
  const live0 = await liveD("n1", "n2");
  const p = await center("n2");
  await c.drag(p.x, p.y, p.x + 90, p.y + 70, { release: false }); await c.sleep(300);
  const liveMid = await liveD("n1", "n2");
  ok("panah bergerak langsung selama menyeret", liveMid !== null && liveMid !== live0 && pathD("n1", "n2") === before.d12, `${live0} -> ${liveMid}`);
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x + 90, y: p.y + 70, button: "left", buttons: 0, clickCount: 1 }); await c.sleep(1500);
  const after = { d12: pathD("n1", "n2"), d23: pathD("n2", "n3"), node: node("n2") };
  ok("geser menulis left/top inline (tetap absolute)", after.node !== before.node && /position: absolute/.test(after.node), after.node);
  ok("kedua konektor n2 dihitung ulang di sumber", after.d12 !== before.d12 && after.d23 !== before.d23, `${before.d12} -> ${after.d12}`);
  ok("path live sama dengan path di sumber", (await liveD("n1", "n2")) === after.d12 && (await liveD("n2", "n3")) === after.d23);
  ok("preview tidak dimuat ulang saat menggeser", (await c.frameEval(IF, `window.__marker`)) === 1);
  await c.shot(dir + "/e2e-flowchart.png");
  await c.eval(`document.querySelector('.insp .top button[aria-label="Urungkan"]')?.click()`); await c.sleep(1800);
  ok("satu undo mengembalikan node dan konektor", node("n2") === before.node && pathD("n1", "n2") === before.d12 && pathD("n2", "n3") === before.d23);

  // 6. Putuskan satu konektor lewat daftar
  await c.click((await center("n2")).x, (await center("n2")).y); await c.sleep(600);
  await c.eval(`document.querySelector('.insp .links button')?.click()`); await c.sleep(1800);
  ok("hapus koneksi dari panel Koneksi", pathD("n2", "n3") === null && pathD("n1", "n2") !== null);

  // 7. Hapus node: konektor yatimnya ikut hilang
  await c.click((await center("n2")).x, (await center("n2")).y); await c.sleep(500);
  await inspBtn("Hapus"); await c.sleep(1800);
  ok("menghapus node membuang konektornya", !node("n2") && pathD("n1", "n2") === null && count(/data-from=/g) === 0, `${node("n2")} | ${count(/data-from=/g)} | ${count(/data-node=/g)}`);

  const errs = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", errs.length === 0, errs.slice(0, 3).join(" | "));
  console.log(results.join("\n"));
} finally { c.close(); }
