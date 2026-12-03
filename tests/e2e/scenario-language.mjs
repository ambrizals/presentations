// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-language.mjs
import { launch, MOCK } from "./cdp.mjs";
import { dir, api, deckFile } from "./helpers.mjs";
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const SYS = (lang) => `Object.defineProperty(navigator, 'language', { get: () => '${lang}' }); Object.defineProperty(navigator, 'languages', { get: () => ['${lang}'] });`;
async function session(lang, fn) {
  const c = await launch({ width: 1440, height: 860 });
  try {
    await c.send("Page.addScriptToEvaluateOnNewDocument", { source: SYS(lang) + MOCK });
    await fn(c);
  } finally { c.close(); }
}
const text = (c, sel) => c.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
const leak = (c) => c.eval(`(() => { const t = document.body.innerText; const m = t.match(/\\b(?:common|home|viewer|studio|chat|inspector|settings|errors|fonts|templates)\\.[A-Za-z]+(?:\\.[A-Za-z0-9]+)*/g); return JSON.stringify(m ?? []); })()`).then(JSON.parse);
const pickLang = async (c, label) => {
  await c.eval(`document.querySelector('.titlebar button[aria-label]:last-child, .titlebar .tb-icon').click()`); await c.sleep(600);
  await c.eval(`document.querySelector('.settings .sel.field').click()`); await c.sleep(300);
  await c.eval(`[...document.querySelectorAll('.menu li')].find(li => li.innerText.includes(${JSON.stringify(label)})).click()`); await c.sleep(500);
};
try {
  // 1. deteksi bahasa sistem (tanpa pilihan tersimpan)
  await api("__reset_prefs");
  await session("id-ID", async (c) => {
    await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(3000);
    ok("sistem id-ID => UI Indonesia", (await text(c, ".tb-title")) === "Presentasi", await text(c, ".tb-title"));
    ok("html lang=id", (await c.eval(`document.documentElement.lang`)) === "id");
  });
  await session("fr-FR", async (c) => {
    await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(3000);
    ok("sistem fr-FR => cadangan Inggris", (await text(c, ".tb-title")) === "Presentations", await text(c, ".tb-title"));
    ok("html lang=en", (await c.eval(`document.documentElement.lang`)) === "en");
  });
  // 2. ganti bahasa seketika + tersimpan
  await session("en-US", async (c) => {
    await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(3000);
    ok("Home (en): judul 'Presentations'", (await text(c, ".tb-title")) === "Presentations");
    await c.eval(`document.querySelector('.titlebar .tb-icon').click()`); await c.sleep(600);
    ok("modal: tab pertama Umum/General aktif", (await text(c, ".settings .rail button.on")) === "General", await text(c, ".settings .rail button.on"));
    ok("modal: pemilih bahasa menampilkan English", (await text(c, ".settings .sel.field")).includes("English"));
    await c.eval(`document.querySelector('.settings .sel.field').click()`); await c.sleep(300);
    await c.shot(dir + "/lang-menu.png");
    await c.eval(`[...document.querySelectorAll('.menu li')].find(li => li.innerText.includes('Bahasa Indonesia')).click()`); await c.sleep(600);
    ok("ganti ke Indonesia: judul Home berubah seketika", (await text(c, ".tb-title")) === "Presentasi", await text(c, ".tb-title"));
    ok("ganti ke Indonesia: tab modal ikut berubah", (await text(c, ".settings .rail button.on")) === "Umum", await text(c, ".settings .rail button.on"));
    ok("html lang=id setelah ganti", (await c.eval(`document.documentElement.lang`)) === "id");
    ok("pilihan disimpan ke backend", (await api("app_get_language")) === "id");
  });
  // 3. pilihan tersimpan menang atas bahasa sistem
  await session("en-US", async (c) => {
    await c.send("Page.navigate", { url: "http://localhost:1420/#/" }); await c.sleep(3000);
    ok("sistem en-US tetapi tersimpan id => UI Indonesia", (await text(c, ".tb-title")) === "Presentasi", await text(c, ".tb-title"));
  });
  // 4. Studio di kedua bahasa + tidak ada kunci mentah bocor
  for (const [lang, expect] of [["id", { rail: "Slide", ph: "Minta perubahan atau buat presentasi…", mode: "Ubah", design: "Desain" }], ["en", { rail: "Slides", ph: "Ask for changes or create a presentation…", mode: "Edit", design: "Design" }]]) {
    await api("app_set_language", { language: lang });
    await session("en-US", async (c) => {
      await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" }); await c.sleep(1500);
      await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(4000);
      ok(`Studio (${lang}): placeholder chat`, (await c.eval(`document.querySelector('.composer textarea')?.placeholder`)) === expect.ph, await c.eval(`document.querySelector('.composer textarea')?.placeholder`));
      ok(`Studio (${lang}): tab Desain`, (await c.eval(`[...document.querySelectorAll('.tabs button')].map(b=>b.innerText).join('|')`)).startsWith(expect.design), await c.eval(`[...document.querySelectorAll('.tabs button')].map(b=>b.innerText).join('|')`));
      await c.eval(`document.querySelector('.activity button:nth-child(2)').click()`); await c.sleep(2500);
      ok(`Studio (${lang}): judul panel slide`, (await text(c, ".rail .sidehead")).toLowerCase().startsWith(expect.rail.toLowerCase()), await text(c, ".rail .sidehead"));
      const lk = await leak(c);
      ok(`Studio (${lang}): tanpa kunci terjemahan mentah`, lk.length === 0, lk.join(","));
      await c.shot(dir + `/lang-studio-${lang}.png`);
      ok(`Studio (${lang}): tanpa galat konsol`, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).slice(0, 2).join("|"));
    });
  }
} catch (e) { res.push("ERROR " + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); }
