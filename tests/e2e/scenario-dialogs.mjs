// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-dialogs.mjs
import { launch, MOCK } from "./cdp.mjs";
import { api } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const count = (sel) => c.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
const delSlide = (i) => c.eval(`document.querySelectorAll('.rail .item')[${i}]?.querySelector('.acts button[aria-label="Hapus slide"]')?.click()`);
const setAsk = (v) => c.eval(`window.__mock.ask = ${v}`);
async function send(t) {
  await c.eval(`(() => { const ta=document.querySelector('.composer textarea'); ta.value=${JSON.stringify(t)}; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await c.sleep(100); await c.eval(`document.querySelector('.composer button[aria-label="Kirim"]').click()`); await c.sleep(1200);
}
try {
  await api("__reset");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.setItem('studio.activity','slides')`); await c.send("Page.reload"); await c.sleep(4000);

  // --- hapus slide
  const n0 = await count(".rail .item");
  await setAsk(false); await delSlide(1); await c.sleep(1200);
  ok("slide: Batal => tidak terhapus", (await count(".rail .item")) === n0, `${n0} -> ${await count(".rail .item")}`);
  await setAsk(true); await delSlide(1); await c.sleep(1500);
  ok("slide: Hapus => terhapus tepat satu", (await count(".rail .item")) === n0 - 1, `${n0} -> ${await count(".rail .item")}`);
  const asks = await calls("plugin:dialog|message");
  ok("dialog yang dipakai adalah plugin ask (bukan window.confirm)", asks.length === 2 && (await calls("window.confirm")).length === 0, `ask=${asks.length} confirm=${(await calls("window.confirm")).length}`);
  ok("judul & pesan dialog sesuai", asks[0].args.title === "Hapus slide" && asks[0].args.message.startsWith('Hapus slide "') && asks[0].args.kind === "warning" && asks[0].args.buttons?.OkCancelCustom?.[0] === "Hapus", JSON.stringify(asks[0].args).slice(0, 200));

  // klik berulang saat dialog menunggu: hanya satu dialog
  await c.eval(`window.__calls.length = 0; window.__mock.ask = new Promise(() => {}); 0`);
  await delSlide(0); await delSlide(0); await delSlide(0); await c.sleep(500);
  ok("klik hapus berulang saat dialog terbuka: hanya satu dialog", (await calls("plugin:dialog|message")).length === 1, (await calls("plugin:dialog|message")).length);
  ok("slide belum terhapus selama dialog menunggu jawaban", (await count(".rail .item")) === n0 - 1);

  // --- hapus percakapan (thread)
  await c.send("Page.reload"); await c.sleep(1500); await c.eval(`localStorage.setItem('studio.activity','chat')`); await c.send("Page.reload"); await c.sleep(4000);
  await send("pesan di thread pertama");
  await c.eval(`document.querySelector('.newchat').click()`); await c.sleep(500);
  await send("pesan di thread kedua");
  const openMenu = async () => { await c.eval(`document.querySelector('.threadwrap .trigger').click()`); await c.sleep(300); };
  const delThread = async () => { await c.eval(`[...document.querySelectorAll('.pop li')].find(li => li.innerText.includes('thread kedua')).querySelector('button[aria-label="Hapus percakapan"]').click()`); await c.sleep(900); };
  await setAsk(false); await openMenu(); await delThread();
  await openMenu();
  ok("thread: Batal => tidak terhapus", (await count(".pop li")) === 2, await count(".pop li"));
  await c.eval(`document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await c.sleep(200);
  await setAsk(true); await openMenu(); await delThread(); await openMenu();
  ok("thread: Hapus => terhapus", (await count(".pop li")) === 1, await count(".pop li"));

  // --- Reset data di Viewer
  await c.send("Page.navigate", { url: "http://localhost:1420/#/present/belajar-variabel" });
  await c.sleep(2500);
  await c.eval(`window.__calls.length = 0`);
  await setAsk(false);
  await c.eval(`[...document.querySelectorAll('.viewer .controls button')].find(b => b.innerText.includes('Reset')).click()`); await c.sleep(800);
  ok("viewer: Batal => state_reset tidak dipanggil", (await calls("state_reset")).length === 0);
  await setAsk(true);
  await c.eval(`[...document.querySelectorAll('.viewer .controls button')].find(b => b.innerText.includes('Reset')).click()`); await c.sleep(800);
  ok("viewer: Reset => state_reset dipanggil sekali", (await calls("state_reset")).length === 1, (await calls("state_reset")).length);
  ok("tanpa galat konsol", c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).slice(0, 2).join("|"));
} catch (e) { res.push("ERROR " + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); c.close(); }
