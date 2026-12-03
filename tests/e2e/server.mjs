// Emulasi backend Tauri + protokol slide:// untuk uji end-to-end di Chrome.
//
// Dipakai oleh skenario di tests/e2e. Menyajikan:
//   - POST /__api/<perintah>: tiruan perintah Tauri (data dalam memori / salinan sementara deck contoh)
//   - GET  /<id>/<berkas>[?mode=edit|thumb]: tiruan protokol slide:// (skrip bridge/editor dibaca dari sumber Rust)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
// Library sementara berisi salinan examples/belajar-variabel; `__reset_deck` memulihkannya.
const LIB = fs.mkdtempSync(path.join(os.tmpdir(), "studio-e2e-lib-"));
const PORT = Number(process.env.E2E_API_PORT ?? 8099);

function resetDeck() {
  fs.rmSync(path.join(LIB, "belajar-variabel"), { recursive: true, force: true });
  fs.cpSync(path.join(REPO, "examples/belajar-variabel"), path.join(LIB, "belajar-variabel"), {
    recursive: true,
    filter: (p) => !p.includes(".studio"),
  });
}
resetDeck();
process.on("exit", () => fs.rmSync(LIB, { recursive: true, force: true }));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));

function scripts() {
  const rs = fs.readFileSync(`${REPO}/src-tauri/src/protocol.rs`, "utf8");
  const grab = (name) => new RegExp(`const ${name}: &str = r#"(.*?)"#;`, "s").exec(rs)[1];
  return { BRIDGE: grab("BRIDGE"), THUMB: grab("THUMB_BRIDGE"), EDITOR: fs.readFileSync(`${REPO}/src-tauri/src/editor.js`, "utf8") };
}
function inject(html, mode) {
  const { BRIDGE, THUMB, EDITOR } = scripts();
  const script = mode === "edit" ? `${BRIDGE}<script>\n${EDITOR}\n</script>` : mode === "thumb" ? THUMB : BRIDGE;
  const m = /<head[\s>]/i.exec(html);
  if (m) { const close = html.indexOf(">", m.index) + 1; return html.slice(0, close) + script + html.slice(close); }
  return script + html;
}

const MIME = { html: "text/html; charset=utf-8", png: "image/png", svg: "image/svg+xml", jpg: "image/jpeg", css: "text/css", js: "text/javascript" };
const store = { index: new Map(), threads: new Map(), legacy: null, retired: false, failCompact: false, compactCalls: 0 };
const prefs = { language: null };
const state = { ai: { provider: "kilo", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/free" }, keys: new Set() };
const api = {
  get_library_path: () => LIB,
  app_get_language: () => prefs.language,
  app_set_language: ({ language }) => { prefs.language = language; return null; },
  __reset_prefs: () => { prefs.language = null; return null; },
  __reset_deck: () => { resetDeck(); return null; },
  deck_read: ({ id }) => ({ html: fs.readFileSync(`${LIB}/${id}/index.html`, "utf8"), meta: fs.existsSync(`${LIB}/${id}/meta.json`) ? fs.readFileSync(`${LIB}/${id}/meta.json`, "utf8") : "{}" }),
  deck_write: ({ id, html }) => { fs.writeFileSync(`${LIB}/${id}/index.html`, html); return null; },
  deck_update_meta: ({ id, meta }) => { fs.writeFileSync(`${LIB}/${id}/meta.json`, meta); return null; },
  deck_history: () => [],
  chat_load: () => store.legacy,
  chat_retire_legacy: () => { store.retired = true; store.legacy = null; return null; },
  thread_index_load: ({ id }) => store.index.get(id) ?? null,
  thread_index_save: ({ id, json }) => { store.index.set(id, json); return null; },
  thread_load: ({ id, tid }) => store.threads.get(id + "/" + tid) ?? null,
  thread_save: ({ id, tid, json }) => { store.threads.set(id + "/" + tid, json); return null; },
  thread_delete: ({ id, tid }) => { store.threads.delete(id + "/" + tid); return null; },
  ai_compact: ({ messages }) => { store.compactCalls++; if (store.failCompact) throw "Koneksi gagal (uji)"; return "- ringkasan uji dari " + messages.length + " pesan"; },
  __reset: () => { store.index.clear(); store.threads.clear(); store.legacy = null; store.retired = false; store.failCompact = false; store.compactCalls = 0; return null; },
  __set: ({ key, value }) => { store[key] = value; return null; },
  __get: ({ key }) => store[key],
  ai_presets: () => [
    { id: "kilo", label: "Kilo Code", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/free", key_required: false, models: ["kilo-auto/free"] },
    { id: "anthropic", label: "Anthropic (Claude)", base_url: "https://api.anthropic.com", model: "claude-sonnet-5-5", key_required: true, models: ["claude-sonnet-5-5"] },
    { id: "custom", label: "Kustom", base_url: "", model: "", key_required: false, models: [] },
  ],
  ai_get_settings: () => ({ ...state.ai, has_key: state.keys.has(state.ai.provider) }),
  ai_set_settings: ({ settings }) => { state.ai = { provider: settings.provider, base_url: settings.base_url || "https://x", model: settings.model || "m" }; return state.ai; },
  ai_set_key: ({ provider }) => { state.keys.add(provider); return null; },
  ai_clear_key: ({ provider }) => { state.keys.delete(provider); return null; },
  ai_test: () => "Terhubung (mock)",
  ai_has_key: ({ provider }) => state.keys.has(provider),
  list_presentations: () => [{ id: "belajar-variabel", title: "Belajar Variabel", description: null, author: null, date: null, thumbnail: null }],
  ai_list_models: () => ["kilo-auto/free"],
  state_load: () => ({}),
  state_set: () => null,
  state_reset: () => null,
  watch_deck: () => null,
  unwatch_deck: () => null,
};

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.end();
  if (url.pathname.startsWith("/__api/")) {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const cmd = url.pathname.slice(7);
      try {
        if (!api[cmd]) throw `perintah tidak ditiru: ${cmd}`;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ result: api[cmd](body ? JSON.parse(body) : {}) ?? null }));
      } catch (e) { res.end(JSON.stringify({ error: String(e) })); }
    });
    return;
  }
  const rel = decodeURIComponent(url.pathname).replace(/^\//, "");
  const file = path.join(LIB, rel);
  if (!file.startsWith(LIB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end("nf"); }
  const ext = path.extname(file).slice(1);
  res.setHeader("content-type", MIME[ext] ?? "application/octet-stream");
  res.setHeader("cache-control", "no-store");
  if (path.basename(file) === "index.html") return res.end(inject(fs.readFileSync(file, "utf8"), url.searchParams.get("mode")));
  res.end(fs.readFileSync(file));
}).listen(PORT, () => console.log("server up", PORT));
