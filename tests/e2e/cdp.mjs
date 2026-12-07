// Driver Chrome DevTools Protocol minimal (WebSocket bawaan Node) + tiruan Tauri untuk skenario e2e.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const CHROME = process.env.CHROME_PATH ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : "google-chrome");

export async function launch({ width = 1600, height = 950 } = {}) {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/e2e-chrome-`);
  const proc = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=9333", `--window-size=${width},${height}`, `--user-data-dir=${dir}`,
    "--no-first-run", "--disable-gpu", "--host-resolver-rules=MAP slide.localhost 127.0.0.1:8099",
    "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "about:blank",
  ], { stdio: "ignore" });
  let list;
  for (let i = 0; i < 50; i++) {
    try { list = await (await fetch("http://127.0.0.1:9333/json/list")).json(); if (list.find((t) => t.type === "page")) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const logs = [];
  const targets = new Map(); // sessionId -> targetInfo: iframe preview lintas-origin berjalan sebagai target terpisah
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === "Target.attachedToTarget") targets.set(d.params.sessionId, d.params.targetInfo);
    else if (d.method === "Target.detachedFromTarget") targets.delete(d.params.sessionId);
    else if (d.method === "Target.targetInfoChanged") for (const [sid, t] of targets) if (t.targetId === d.params.targetInfo.targetId) targets.set(sid, d.params.targetInfo);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); }
    else if (d.method === "Runtime.consoleAPICalled") logs.push(`[${d.params.type}] ` + d.params.args.map((a) => a.value ?? a.description ?? JSON.stringify(a.preview ?? a)).join(" "));
    else if (d.method === "Runtime.exceptionThrown") logs.push("[exception] " + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text));
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.method === "Page.javascriptDialogOpening") { logs.push("[dialog] " + d.params.message.slice(0, 120)); send("Page.handleJavaScriptDialog", { accept: true }); } });
  const api = {
    send, logs,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    eval: async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "eval error"); return r.result.value; },
    shot: async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.data, "base64")); },
    click: async (x, y, { dbl = false } = {}) => {
      for (const t of ["mouseMoved"]) await send("Input.dispatchMouseEvent", { type: t, x, y });
      for (let n = 1; n <= (dbl ? 2 : 1); n++) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: n });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: n });
      }
    },
    // Evaluasi di dalam iframe yang URL-nya memuat `urlPart` (mis. "mode=edit"). Iframe preview lintas-origin,
    // jadi lewat konteks eksekusi CDP, bukan lewat contentWindow.
    frameEval: async (urlPart, expression) => {
      const hit = [...targets].filter(([, t]) => t.type === "iframe" && t.url.includes(urlPart)).pop();
      if (!hit) throw new Error("iframe tidak ditemukan: " + urlPart + " | targets: " + [...targets.values()].map((t) => t.type + ":" + t.url).join(" ; "));
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, hit[0]);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "eval error");
      return r.result.value;
    },
    // Seret dengan tombol kiri lewat beberapa mouseMoved (agar pointermove perantara terkirim).
    drag: async (x1, y1, x2, y2, { steps = 8, modifiers = 0, release = true } = {}) => {
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1, modifiers });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1, modifiers });
      for (let i = 1; i <= steps; i++) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps, button: "left", buttons: 1, modifiers });
      }
      if (release) await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", buttons: 0, clickCount: 1, modifiers });
    },
    insertText: (text) => send("Input.insertText", { text }),
    key: async (key, opts = {}) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key, ...opts }); await send("Input.dispatchKeyEvent", { type: "keyUp", key, ...opts }); },
    close: () => { try { ws.close(); } catch {} proc.kill(); },
  };
  return api;
}

export const MOCK = `(() => {
  let nextId = 1;
  window.__calls = [];
  window.__mock = { reply: null, ask: true, pick: null, choice: 'cancel' };
  // Meniru plugin dialog Tauri: window.confirm menjadi fungsi async (mengembalikan Promise, bukan boolean).
  window.confirm = async (m) => { window.__calls.push({ cmd: 'window.confirm', args: { message: String(m) } }); return window.__mock.ask; };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback(cb, once) { const id = nextId++; window['_' + id] = (...a) => { if (once) delete window['_' + id]; return cb(...a); }; return id; },
    unregisterCallback(id) { delete window['_' + id]; },
    convertFileSrc(p) { return p; },
    async invoke(cmd, args) {
      window.__calls.push({ cmd, args: JSON.parse(JSON.stringify(args ?? {})) });
      if (cmd === 'plugin:event|listen') return nextId++;
      if (cmd === 'plugin:dialog|message') {
        // Seperti plugin asli: mengembalikan LABEL tombol yang ditekan (ask() membandingkannya dengan okLabel).
        const b = args.buttons;
        // Tiga pilihan (Simpan / Buang / Batal): window.__mock.choice = 'save' | 'discard' | 'cancel'.
        const ync = b && b.YesNoCancelCustom;
        if (ync) return Promise.resolve(window.__mock.choice).then((v) => (v === 'save' ? ync[0] : v === 'discard' ? ync[1] : ync[2]));
        const pair = b && b.OkCancelCustom;
        const ok = pair ? pair[0] : (b && b.Custom ? b.Custom[0] : 'Ok');
        const cancel = pair ? pair[1] : 'Cancel';
        return Promise.resolve(window.__mock.ask).then((v) => (v === true ? ok : cancel));
      }
      // Dialog pilih folder: mengembalikan path yang diset skenario di window.__mock.pick (null = dibatalkan).
      if (cmd === 'plugin:dialog|open') return window.__mock.pick;
      if (cmd.startsWith('plugin:')) return null;
      if (cmd === 'ai_cancel') { const f = window.__mock.cancel; window.__mock.cancel = null; if (f) f(); return null; }
      if (cmd === 'ai_generate') {
        const ch = args.onEvent;
        const reply = window.__mock.reply ?? ('Jawaban untuk: ' + String(args.prompt).slice(0, 30));
        // window.__mock.hold = true: permintaan menggantung sampai ai_cancel, lalu selesai dengan galat ai.cancelled (seperti Rust).
        if (window.__mock.hold) {
          await new Promise((r) => {
            window.__mock.cancel = () => {
              window['_' + ch.id]({ index: 0, message: { type: 'done', explanation: '', html: null, assets: [], error: { code: 'ai.cancelled' } } });
              r();
            };
          });
          return null;
        }
        await new Promise((r) => setTimeout(r, 30));
        window['_' + ch.id]({ index: 0, message: { type: 'delta', text: reply } });
        window['_' + ch.id]({ index: 1, message: Object.assign({ type: 'done', explanation: reply, html: null, assets: [], error: null }, window.__mock.done) });
        return null;
      }
      const r = await fetch('http://localhost:8099/__api/' + cmd, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args ?? {}) });
      const j = await r.json(); if (j.error) throw j.error; return j.result;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
})();`;
