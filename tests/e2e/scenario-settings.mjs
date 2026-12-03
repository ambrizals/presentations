// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-settings.mjs
import { launch, MOCK } from "./cdp.mjs";
import { dir, api, deckFile } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const q = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
try {
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  // Home
  await c.send("Page.navigate", { url: "http://localhost:1420/#/" });
  await c.sleep(2500);
  ok("Home: gear ada di title bar", await q('.titlebar button[aria-label="Pengaturan"]'));
  ok("Home: modal tertutup di awal", !(await q(".settings")));
  await c.eval(`document.querySelector('.titlebar button[aria-label="Pengaturan"]').click()`); await c.sleep(1200);
  ok("Home: modal terbuka", await q(".settings"));
  ok("Home: tab Umum aktif lebih dulu", (await c.eval(`document.querySelector('.settings .rail button.on')?.innerText`)) === "Umum");
  await c.eval(`[...document.querySelectorAll('.settings .rail button')].find(b => b.innerText === 'Konfigurasi AI').click()`); await c.sleep(500);
  ok("Home: tab Konfigurasi AI bisa dibuka", (await c.eval(`document.querySelector('.settings .rail button.on')?.innerText`)) === "Konfigurasi AI");
  const labels = await c.eval(`[...document.querySelectorAll('.settings label')].map(l => l.innerText.split('\\n')[0].trim()).join('|')`);
  ok("Home: field identik dengan dialog lama", labels === "Penyedia|Base URL|Model|API key", labels);
  const btns = await c.eval(`[...document.querySelectorAll('.settings button')].map(b=>b.innerText.trim()).filter(Boolean).join('|')`);
  ok("Home: tombol aksi identik", ["Muat ulang daftar model", "Tes koneksi", "Batal", "Simpan"].every((t) => btns.includes(t)), btns);
  await c.shot(dir + "/settings-home.png");
  await c.key("Escape"); await c.sleep(300);
  ok("Esc menutup modal", !(await q(".settings")));

  // Studio
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(3500);
  ok("Studio: gear ada di title bar", await q('.titlebar button[aria-label="Pengaturan"]'));
  ok("Studio: gear dicabut dari panel chat", !(await q('.sidehead button[title="Pengaturan AI"]')) && !(await c.eval(`[...document.querySelectorAll('.sidehead button')].some(b => b.innerText.includes('⚙'))`)));
  ok("Studio: pemilih provider/model tetap ada di chat", await q('.composer .pickers'));
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: ",", code: "Comma", modifiers: 4 }); await c.sleep(600);
  ok("Cmd+, membuka modal", await q(".settings"), "pintasan");
  await c.eval(`[...document.querySelectorAll('.settings .rail button')].find(b => b.innerText === 'Konfigurasi AI').click()`); await c.sleep(500);
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: ",", code: "Comma", modifiers: 4 });
  await c.eval(`document.querySelector('.settings .rail ~ .content')`);
  // ganti provider ke Anthropic (butuh key) lalu simpan => banner needsSetup muncul di chat
  await c.eval(`(() => { const sel=document.querySelector('.settings select'); sel.value='anthropic'; sel.dispatchEvent(new Event('change',{bubbles:true})); })()`); await c.sleep(600);
  await c.eval(`[...document.querySelectorAll('.settings button')].find(b=>b.innerText.trim()==='Simpan').click()`); await c.sleep(1200);
  ok("Simpan menutup modal", !(await q(".settings")));
  ok("pemilih chat ikut berubah ke Anthropic", (await c.eval(`document.querySelector('.composer .provider')?.innerText`)).includes("Anthropic"), await c.eval(`document.querySelector('.composer .provider')?.innerText`));
  ok("banner needsSetup muncul (key belum ada)", await q(".setup"));
  await c.eval(`document.querySelector('.setup button')?.click()`); await c.sleep(800);
  res.push('info provider-label=' + await c.eval(`document.querySelector('.composer .provider')?.innerText`) + ' setup=' + await q('.setup') + ' modalOpen=' + await q('.settings'));
  ok("tombol Atur AI membuka modal global", await q(".settings"));
  ok("tombol Atur AI membuka langsung tab Konfigurasi AI", (await c.eval(`document.querySelector('.settings .rail button.on')?.innerText`)) === "Konfigurasi AI");
  await c.shot(dir + "/settings-studio.png");
  const errs = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", errs.length === 0, errs.slice(0, 2).join("|"));
} catch (e) { res.push('ERROR ' + String(e).slice(0, 200)); } finally { console.log(res.join("\n")); c.close(); }
