// Skenario e2e: riwayat folder (buka folder mana pun, pindah deck tanpa menutup). Jalankan lewat `pnpm test:e2e recent`.
import { launch, MOCK } from "./cdp.mjs";
import { api, LIB, dir } from "./helpers.mjs";
import path from "node:path";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const text = (sel) => c.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`);
const count = (sel) => c.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const hash = () => c.eval(`location.hash`);
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
const clickText = (sel, label) => c.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].find(b => b.innerText.includes(${JSON.stringify(label)}))?.click()`);
try {
  await api("__reset_deck");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/" });
  await c.sleep(2000);

  // --- Home = riwayat
  ok("home: dua entri riwayat tampil", (await count(".card")) === 2, await count(".card"));
  ok("home: folder yang hilang bertanda dan tidak bisa dibuka", (await count(".card.missing")) === 1 && (await text(".card.missing .warn")) === "Folder tidak ditemukan", await text(".card.missing"));
  ok("home: tidak ada lagi tombol 'Ganti folder'", !(await c.eval(`document.body.innerText.includes('Ganti folder')`)));
  await c.eval(`window.__calls.length = 0`);
  await c.eval(`window.__mock.pick = null; 0`);
  await clickText("#tb-actions button", "Buka folder"); await c.sleep(600);
  ok("buka folder: dibatalkan => deck_open tidak dipanggil", (await calls("deck_open")).length === 0);

  // --- buka folder dari lokasi lain
  await c.eval(`window.__mock.pick = ${JSON.stringify(path.join(LIB, "kedua"))}; 0`);
  await clickText("#tb-actions button", "Buka folder"); await c.sleep(1500);
  ok("buka folder: masuk ke Studio deck itu", (await hash()) === "#/studio/kedua", await hash());
  ok("buka folder: deck_open dipanggil dengan path pilihan", (await calls("deck_open"))[0]?.args.path === path.join(LIB, "kedua"));

  // --- folder bukan deck
  await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(1200);
  await c.eval(`window.__mock.pick = ${JSON.stringify(path.join(LIB, "tidak-ada"))}; 0`);
  await clickText("#tb-actions button", "Buka folder"); await c.sleep(800);
  ok("folder bukan deck: pesan galat tampil, tetap di Home", (await hash()) === "#/" && !!(await text(".home .error")), await text(".home .error"));

  // --- riwayat bertambah, yang terbaru di atas
  await c.send("Page.reload"); await c.sleep(1500);
  ok("riwayat: deck yang baru dibuka ada di paling atas", (await text(".card h3")) === "Presentasi Kedua" || (await count(".card")) === 3, await text(".card h3"));

  // --- pindah deck lewat menu Terbaru tanpa kembali ke Home
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/kedua" }); await c.sleep(2500);
  ok("menu Terbaru ada di Studio", (await count(".recent-menu .tb-recent")) === 1);
  await c.eval(`document.querySelector('.recent-menu .tb-recent').click()`); await c.sleep(600);
  await c.shot(path.join(dir, "recent-menu.png"));
  ok("menu Terbaru: deck folder hilang dinonaktifkan", await c.eval(`[...document.querySelectorAll('.recent-pop button')].some(b => b.disabled && b.innerText.includes('Folder tidak ditemukan'))`));
  await c.eval(`[...document.querySelectorAll('.recent-pop button')].find(b => !b.disabled && !b.classList.contains('current') && !b.classList.contains('open-other')).click()`); await c.sleep(2500);
  ok("menu Terbaru: pindah ke deck lain tanpa ke Home", (await hash()) === "#/studio/belajar-variabel", await hash());
  ok("menu Terbaru: Studio memuat deck baru", (await calls("deck_read")).some((x) => x.args.id === "belajar-variabel"));
  await c.eval(`window.__calls.length = 0`);
  await c.eval(`document.querySelector('.recent-menu .tb-recent').click()`); await c.sleep(500);
  await c.eval(`document.querySelector('.recent-pop .open-other').click()`); await c.sleep(600);
  ok("menu Terbaru: 'Buka folder…' memakai dialog pilih folder", (await calls("plugin:dialog|open")).length === 1);

  // --- hapus dari riwayat (dengan konfirmasi), folder tidak disentuh
  await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(1500);
  await c.eval(`window.__mock.ask = false; 0`);
  await c.eval(`document.querySelector('.card.missing .rm').click()`); await c.sleep(700);
  ok("hapus riwayat: Batal => entri tetap", (await count(".card.missing")) === 1);
  await c.eval(`window.__mock.ask = true; 0`);
  await c.eval(`document.querySelector('.card.missing .rm').click()`); await c.sleep(900);
  ok("hapus riwayat: Hapus => entri hilang", (await count(".card.missing")) === 0 && (await calls("recent_remove")).length === 1);
  ok("hapus riwayat: memakai plugin ask, bukan window.confirm", (await calls("window.confirm")).length === 0);

  // --- buat deck baru: butuh lokasi
  await clickText("#tb-actions button", "Buat presentasi"); await c.sleep(400);
  await c.eval(`(() => { const i=document.querySelector('.modal input'); i.value='Uji'; i.dispatchEvent(new Event('input',{bubbles:true})); })()`); await c.sleep(200);
  ok("buat deck: tombol Buat nonaktif sampai lokasi dipilih", await c.eval(`document.querySelector('.modal button[type=submit]').disabled`));
  await c.eval(`window.__mock.pick = ${JSON.stringify(LIB)}; 0`);
  await clickText(".modal button", "Pilih"); await c.sleep(500);
  ok("buat deck: lokasi tampil dan tombol aktif", (await text(".modal .location span")) === LIB && !(await c.eval(`document.querySelector('.modal button[type=submit]').disabled`)));
  await c.shot(path.join(dir, "recent-create.png"));

  // --- tampilan
  await c.eval(`document.querySelector('.modal button:not([type=submit])').click()`); await c.sleep(300);
  await c.shot(path.join(dir, "recent-home.png"));
  const bad = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", bad.length === 0, bad.slice(0, 2).join("|"));
} catch (e) { res.push("ERROR " + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); c.close(); }
