// Skenario e2e: tampilan Studio Design / AI. `pnpm test:e2e ai-view`
import { launch, MOCK } from "./cdp.mjs";
import { dir, api } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const q = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
const visible = (sel) => c.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'; })()`);
const width = (sel) => c.eval(`Math.round(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().width)`);
const swBtn = (i) => c.eval(`document.querySelectorAll('.view-switch button')[${i}].click(); 0`);
const key = (k, extra = "") => c.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: true, metaKey: true, bubbles: true, cancelable: true${extra} })); 0`);
try {
  await api("__reset"); await api("__reset_prefs"); await api("app_set_language", { language: "id" });
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(3500);

  // 1. Awal: Design
  ok("pemilih tampilan ada di title bar", (await c.eval(`document.querySelectorAll('.titlebar .view-switch button').length`)) === 2);
  ok("awal: tampilan Design", await c.eval(`document.querySelectorAll('.view-switch button')[0].classList.contains('on')`));
  ok("awal: activity bar dan panel kode tampak", (await visible(".activity")) && (await visible(".pane--code")));
  ok("awal: toggle Edit/View pratinjau tampak", await q(".preview .seg"));
  await c.eval(`document.querySelector('.preview .seg button:nth-child(2)').click(); 0`); await c.sleep(300); // pilih View di Design
  await c.eval(`document.querySelector('.preview .seg button:nth-child(1)').click(); 0`); await c.sleep(300); // kembali ke Edit
  // tulis draft di chat untuk memeriksa bahwa ia selamat saat pindah tampilan
  await c.eval(`(() => { const ta=document.querySelector('.composer textarea'); ta.value='draft yang harus bertahan'; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await c.sleep(150);

  // 2. Pindah ke AI
  await swBtn(1); await c.sleep(1200);
  ok("AI: tombol AI aktif", await c.eval(`document.querySelectorAll('.view-switch button')[1].classList.contains('on')`));
  ok("AI: kelas studio--ai", await q(".studio.studio--ai"));
  ok("AI: activity bar, panel kode, dan pemisahnya tersembunyi", !(await visible(".activity")) && !(await visible(".pane--code")) && !(await visible(".split--code")));
  ok("AI: chat tampak dengan lebar 400", (await visible(".composer textarea")) && (await width(".pane.side")) === 400, await width(".pane.side"));
  ok("AI: pratinjau mengisi sisa lebar", (await width(".preview")) > 700, await width(".preview"));
  ok("AI: toggle Edit/View pratinjau disembunyikan", !(await q(".preview .seg")));
  ok("AI: bilah sisip (InsertBar) tidak tampil", !(await q(".preview .insert")));
  ok("AI: draft chat tidak hilang (ChatPanel tidak di-unmount)", (await c.eval(`document.querySelector('.composer textarea').value`)) === "draft yang harus bertahan");
  ok("AI: pemilih mode chat tetap tampil", await visible(".composer .pickers"));
  await c.shot(dir + "/ai-view.png");

  // 3. Lebar chat bisa diseret dan terpisah dari lebar panel Design
  const pe = (target, type, x) => c.eval(`${target}.dispatchEvent(new PointerEvent('${type}', { clientX: ${x}, clientY: 400, bubbles: true, cancelable: true, button: 0 }))`);
  await pe(`document.querySelector('.split')`, "pointerdown", 400);
  await pe("window", "pointermove", 480); await c.sleep(100);
  ok("seret +80 melebarkan chat di tampilan AI", (await width(".pane.side")) === 480, await width(".pane.side"));
  await pe("window", "pointerup", 480); await c.sleep(100);

  // 4. Persist per deck setelah reload
  await c.send("Page.reload"); await c.sleep(3500);
  ok("reload: tampilan AI diingat", await q(".studio.studio--ai"));
  ok("reload: lebar chat AI diingat", (await width(".pane.side")) === 480, await width(".pane.side"));

  // 5. Kembali ke Design lewat pintasan: layout lama pulih, mode pratinjau lama pulih
  await key("1"); await c.sleep(1200);
  ok("Ctrl/Cmd+1: kembali ke Design", !(await q(".studio.studio--ai")) && (await visible(".activity")) && (await visible(".pane--code")));
  ok("Design: lebar panel samping kembali 300", (await width(".pane.side")) === 300, await width(".pane.side"));
  ok("Design: toggle Edit/View kembali dengan Edit aktif", await c.eval(`document.querySelector('.preview .seg button:nth-child(1)').classList.contains('on')`));
  await key("2"); await c.sleep(1000);
  ok("Ctrl/Cmd+2: ke tampilan AI", await q(".studio.studio--ai"));

  // 6. Tampilan lain untuk deck lain tidak ikut berubah
  const other = await c.eval(`localStorage.getItem('studio.view')`);
  ok("pilihan disimpan per deck", other.includes("belajar-variabel") && !other.includes("kedua"), other);

  ok("tanpa galat konsol", c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).join("|"));
  console.log(res.join("\n"));
} finally { c.close(); }
