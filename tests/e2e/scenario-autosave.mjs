// Skenario e2e: auto save per presentasi, draft di memori, Simpan / Cmd+S, penjaga perubahan belum disimpan,
// dan insert bar melayang (Dock). Jalankan lewat `pnpm test:e2e autosave`.
import fs from "node:fs";
import { launch, MOCK } from "./cdp.mjs";
import { api, dir, deckFile } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const MARK = "Tulis teks di sini.";
const ID = "belajar-variabel";
const occ = (s) => s.split(MARK).length - 1;
const disk = () => fs.readFileSync(deckFile(ID), "utf8");
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
const clearCalls = () => c.eval(`window.__calls.length = 0`);
const text = (sel) => c.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`);
const hash = () => c.eval(`location.hash`);
const insertText = async () => { await c.eval(`document.querySelector('.insert button[aria-label="Teks"]').click()`); await c.sleep(1500); };
const switchOn = () => c.eval(`document.querySelector('.tb-switch input').checked`);
const toggle = async () => { await c.eval(`document.querySelector('.tb-switch input').click()`); await c.sleep(600); };
const draft = () => api("__draft", { id: ID });
const saveBtn = () => c.eval(`(() => { const b=[...document.querySelectorAll('#tb-actions button')].find(x => x.innerText.trim() === 'Simpan'); return b ? { disabled: b.disabled, title: b.title } : null; })()`);
// Menunggu Studio siap (toggle ada dan deck termuat) alih-alih tidur tetap, agar tidak bergantung pada kecepatan mesin.
const ready = async (id) => {
  for (let i = 0; i < 60; i++) {
    const r = await c.eval(`location.hash === '#/studio/${id}' && !!document.querySelector('.tb-switch input') && !!document.querySelector('.stage iframe')`).catch(() => false);
    if (r) return c.sleep(1200);
    await c.sleep(250);
  }
};
const goStudio = async (id = ID) => {
  await c.send("Page.navigate", { url: `http://localhost:1420/#/studio/${id}` });
  // Perubahan hash diproses asinkron: reload sebelum itu akan memuat ulang halaman LAMA.
  for (let i = 0; i < 40 && (await hash()) !== `#/studio/${id}`; i++) await c.sleep(100);
  await c.send("Page.reload"); await c.sleep(800); await ready(id);
};
const setChoice = (v) => c.eval(`window.__mock.choice = ${JSON.stringify(v)}; 0`);

try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/" + ID });
  await c.sleep(1500);
  await c.eval(`localStorage.clear()`);
  await c.send("Page.reload"); await c.sleep(3500);
  const base = occ(disk());

  // --- bawaan: auto save aktif (perilaku lama)
  ok("bawaan: auto save aktif, tanpa tombol Simpan", (await switchOn()) === true && (await saveBtn()) === null);
  await insertText();
  ok("auto save aktif: perubahan langsung ke disk", occ(disk()) === base + 1, `${base} -> ${occ(disk())}`);
  ok("auto save aktif: tidak memakai draft", (await calls("deck_draft_set")).length === 0 && (await draft()) === null);
  ok("status 'Tersimpan'", (await text(".tb-status")) === "Tersimpan", await text(".tb-status"));

  // --- dock: ikon saja, tooltip, melayang
  const dock = await c.eval(`(() => { const d=document.querySelector('.insert'); if(!d) return null; const r=d.getBoundingClientRect(); const st=document.querySelector('.stage').getBoundingClientRect(); const bs=[...d.querySelectorAll('button')]; return { n: bs.length, textless: bs.every(b => b.innerText.trim()===''), labels: bs.map(b=>b.getAttribute('aria-label')), tips: bs.every(b=>!!b.dataset.tip), svgs: bs.every(b=>!!b.querySelector('svg')), floating: getComputedStyle(d).position==='absolute', inStage: r.top>=st.top && r.bottom<=st.bottom+1, nearBottom: st.bottom-r.bottom < 60, centered: Math.abs((r.left+r.width/2)-(st.left+st.width/2))<4 }; })()`);
  ok("dock: 6 tombol ikon tanpa teks, ber-label dan bertooltip", dock && dock.n === 6 && dock.textless && dock.tips && dock.svgs && dock.labels.join() === "Judul,Teks,Daftar,Media…,Tombol,Diagram", JSON.stringify(dock));
  ok("dock: melayang di tengah-bawah preview", dock && dock.floating && dock.inStage && dock.nearBottom && dock.centered, JSON.stringify(dock));
  const iframeBox = await c.eval(`(() => { const f=document.querySelector('.stage iframe').getBoundingClientRect(); const s=document.querySelector('.stage').getBoundingClientRect(); return Math.abs(f.height-s.height)<1; })()`);
  ok("dock tidak mengecilkan iframe preview", iframeBox === true);
  // Hover sungguhan (mouse CDP): tooltip muncul di atas ikon dan ikon membesar seperti Dock.
  const pos = await c.eval(`(() => { const r=document.querySelector('.insert button[aria-label="Daftar"]').getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x, y: pos.y }); await c.sleep(400);
  const hover = await c.eval(`(() => { const b=document.querySelector('.insert button[aria-label="Daftar"]'); const a=getComputedStyle(b,'::after'); return { tip: a.content, opacity: a.opacity, transform: getComputedStyle(b).transform }; })()`);
  ok("dock: hover menampilkan tooltip dan membesarkan ikon", hover.opacity === "1" && hover.tip.includes("Daftar") && hover.transform !== "none", JSON.stringify(hover));
  await c.shot(dir + "/autosave-dock.png");

  // --- matikan auto save (per presentasi)
  await toggle();
  ok("toggle mati: tombol Simpan muncul (nonaktif karena belum ada perubahan)", (await switchOn()) === false && (await saveBtn())?.disabled === true, JSON.stringify(await saveBtn()));
  ok("pengaturan disimpan per deck", (await c.eval(`localStorage.getItem('studio.autosave.${ID}')`)) === "0");
  ok("tooltip Simpan menampilkan pintasan", /Ctrl\+S|⌘S/.test((await saveBtn())?.title ?? ""), (await saveBtn())?.title);
  await clearCalls();
  await insertText();
  ok("auto save mati: file di disk TIDAK berubah", occ(disk()) === base + 1, `${base + 1} -> ${occ(disk())}`);
  ok("auto save mati: tidak ada deck_write", (await calls("deck_write")).length === 0);
  ok("auto save mati: perubahan ada di draft", occ((await draft()) ?? "") === base + 2, String(occ((await draft()) ?? "")));
  ok("status 'Belum disimpan' dan tombol Simpan aktif", (await text(".tb-status")) === "Belum disimpan" && (await saveBtn())?.disabled === false, `${await text(".tb-status")} ${JSON.stringify(await saveBtn())}`);
  const frameSrc = await c.eval(`document.querySelector('.stage iframe').getAttribute('src')`);
  ok("preview Studio meminta draft (?draft=1)", /draft=1/.test(frameSrc), frameSrc);
  const live = await c.eval(`fetch(${JSON.stringify(frameSrc)}.replace('slide://localhost','http://localhost:8099')).then(r => r.text())`).catch(() => "");
  ok("preview menyajikan draft, bukan file lama", occ(live) === base + 2, String(occ(live)));
  await c.shot(dir + "/autosave-off.png");

  // --- simpan lewat tombol
  await c.eval(`[...document.querySelectorAll('#tb-actions button')].find(x => x.innerText.trim() === 'Simpan').click()`); await c.sleep(800);
  ok("tombol Simpan menulis ke disk sekali", (await calls("deck_write")).length === 1 && occ(disk()) === base + 2, `${(await calls("deck_write")).length} ${occ(disk())}`);
  ok("setelah simpan: draft kosong, status 'Tersimpan', Simpan nonaktif", (await draft()) === null && (await text(".tb-status")) === "Tersimpan" && (await saveBtn())?.disabled === true);

  // --- simpan lewat Ctrl+S
  await insertText();
  await clearCalls();
  await c.key("s", { modifiers: 2, code: "KeyS", windowsVirtualKeyCode: 83 }); await c.sleep(800);
  ok("Ctrl+S menyimpan saat auto save mati", (await calls("deck_write")).length === 1 && occ(disk()) === base + 3, `${(await calls("deck_write")).length} ${occ(disk())}`);

  // --- per deck: deck lain tetap auto save aktif
  await goStudio("kedua");
  ok("deck lain tetap auto save aktif", (await switchOn()) === true && (await saveBtn()) === null, JSON.stringify({ hash: await hash(), on: await switchOn(), save: await saveBtn(), ls: await c.eval(`localStorage.getItem('studio.autosave.kedua')`), err: await text('.error') }));
  await goStudio(ID);
  ok("pengaturan bertahan setelah muat ulang", (await switchOn()) === false);

  // --- penjaga keluar (auto save mati + perubahan belum tersimpan)
  await insertText();
  const dirty = occ((await draft()) ?? "");
  await clearCalls();
  await setChoice("cancel");
  await c.eval(`document.querySelector('.tb-back').click()`); await c.sleep(900);
  ok("keluar: Batal => tetap di Studio, tidak menulis", (await hash()) === `#/studio/${ID}` && (await calls("deck_write")).length === 0, await hash());
  ok("keluar: dialog tiga pilihan dipakai (bukan window.confirm)", (await calls("plugin:dialog|message")).length === 1 && (await calls("window.confirm")).length === 0);
  const dlg = (await calls("plugin:dialog|message"))[0]?.args;
  ok("dialog berisi Simpan / Jangan simpan / Batal", dlg?.buttons?.YesNoCancelCustom?.join("|") === "Simpan|Jangan simpan|Batal", JSON.stringify(dlg?.buttons));
  await setChoice("discard");
  await c.eval(`document.querySelector('.tb-back').click()`); await c.sleep(1200);
  ok("keluar: Jangan simpan => ke Daftar, disk tak berubah, draft dibuang", (await hash()) === "#/" && occ(disk()) === base + 3 && (await draft()) === null, `${await hash()} ${occ(disk())}`);
  await goStudio(ID);
  await insertText();
  await setChoice("save");
  await clearCalls();
  await c.eval(`document.querySelector('.tb-back').click()`); await c.sleep(1200);
  ok("keluar: Simpan => menulis lalu ke Daftar", (await hash()) === "#/" && occ(disk()) === base + 4 && (await calls("deck_write")).length === 1, `${await hash()} ${occ(disk())}`);

  // --- pindah deck lewat menu Terbaru juga dijaga
  await goStudio(ID);
  await insertText();
  await setChoice("cancel");
  await c.eval(`document.querySelector('.recent-menu .tb-recent').click()`); await c.sleep(500);
  await c.eval(`[...document.querySelectorAll('.recent-pop button')].find(b => !b.disabled && !b.classList.contains('current') && !b.classList.contains('open-other'))?.click()`); await c.sleep(900);
  ok("pindah deck: Batal => tetap di deck ini", (await hash()) === `#/studio/${ID}`, await hash());
  await setChoice("discard");

  // --- presentasi membaca dari disk: simpan dulu
  await clearCalls();
  await c.eval(`window.__mock.ask = false; 0`);
  await c.eval(`[...document.querySelectorAll('#tb-actions button')].find(b => b.innerText.includes('Presentasikan')).click()`); await c.sleep(900);
  ok("Presentasikan: Batal => tetap di Studio, tidak menulis", (await hash()) === `#/studio/${ID}` && (await calls("deck_write")).length === 0, await hash());
  await c.eval(`window.__mock.ask = true; 0`);
  await c.eval(`[...document.querySelectorAll('#tb-actions button')].find(b => b.innerText.includes('Presentasikan')).click()`); await c.sleep(1500);
  ok("Presentasikan: OK => menyimpan lalu membuka Viewer", (await hash()) === `#/present/${ID}` && (await calls("deck_write")).length === 1 && occ(disk()) === base + 5, `${await hash()} ${occ(disk())}`);

  // --- menyalakan kembali saat ada perubahan menyimpannya
  await goStudio(ID);
  await insertText();
  await clearCalls();
  await toggle();
  await c.sleep(500);
  ok("menyalakan auto save saat kotor => tersimpan", occ(disk()) === base + 6 && (await switchOn()) === true && (await saveBtn()) === null, `${occ(disk())}`);

  const bad = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", bad.length === 0, bad.slice(0, 2).join("|"));
} catch (e) { res.push("ERROR " + String(e?.stack ?? e).slice(0, 400)); } finally { console.log(res.join("\n")); c.close(); }
