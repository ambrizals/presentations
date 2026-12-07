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

// Riwayat tiruan: satu deck nyata (belajar-variabel) dan satu entri yang foldernya sudah hilang.
// `kedua` disalin ke LIB tetapi belum ada di riwayat, supaya skenario bisa "membuka folder" ke sana.
const recent = [];
// Draft index.html di memori (auto save mati), seperti `Decks` di Rust: dibuang oleh deck_write.
const drafts = new Map();
function copyExample(name) {
  fs.rmSync(path.join(LIB, name), { recursive: true, force: true });
  fs.cpSync(path.join(REPO, "examples", name), path.join(LIB, name), { recursive: true, filter: (p) => !p.includes(".studio") });
}
function resetDeck() {
  copyExample("belajar-variabel");
  copyExample("kedua");
  recent.length = 0;
  drafts.clear();
  recent.push(
    { id: "belajar-variabel", path: path.join(LIB, "belajar-variabel") },
    { id: "folder-hilang", path: path.join(LIB, "tidak-ada", "folder-hilang") },
  );
}
function titleOf(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")).title; } catch { /* tanpa meta.json */ }
  const m = /<title>(.*?)<\/title>/is.exec(fs.readFileSync(path.join(dir, "index.html"), "utf8"));
  return m ? m[1].trim() : path.basename(dir);
}
resetDeck();
process.on("exit", () => fs.rmSync(LIB, { recursive: true, force: true }));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));

function scripts() {
  const rs = fs.readFileSync(`${REPO}/src-tauri/src/preview/domain/bridge.rs`, "utf8");
  const grab = (name) => new RegExp(`const ${name}: &str = r#"(.*?)"#;`, "s").exec(rs)[1];
  return { BRIDGE: grab("BRIDGE"), THUMB: grab("THUMB_BRIDGE"), EDITOR: fs.readFileSync(`${REPO}/src-tauri/src/preview/assets/editor-geom.js`, "utf8") + "\n" + fs.readFileSync(`${REPO}/src-tauri/src/preview/assets/flow-geom.js`, "utf8") + "\n" + fs.readFileSync(`${REPO}/src-tauri/src/preview/assets/editor.js`, "utf8") };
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
const BUILTIN_MODES = [
  { id: "ask", name: "Ask", description: "", instructions: "", builtin: true, permissions: { edit_slides: false, write_assets: false, edit_meta: false, review_first: false } },
  { id: "edit", name: "Edit", description: "", instructions: "", builtin: true, permissions: { edit_slides: true, write_assets: true, edit_meta: false, review_first: false } },
];
const state = { modes: [], ai: { provider: "kilo", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/free" }, keys: new Set() };
const api = {
  __lib: () => LIB,
  // Menyerupai deck_open: folder harus berisi index.html; id = nama folder (di aplikasi nyata: hash path).
  deck_open: ({ path: p }) => {
    if (!fs.existsSync(path.join(p, "index.html"))) throw { code: "deck.not_a_deck", params: { path: p } };
    const id = path.basename(p);
    const at = recent.findIndex((r) => r.id === id);
    if (at >= 0) recent.splice(at, 1);
    recent.unshift({ id, path: p });
    return { id, title: titleOf(p) };
  },
  recent_list: () => recent.map((r) => {
    const missing = !fs.existsSync(path.join(r.path, "index.html"));
    return { id: r.id, path: r.path, title: missing ? path.basename(r.path) : titleOf(r.path), description: null, author: null, date: null, thumbnail: null, missing, last_opened_ms: 0 };
  }),
  recent_remove: ({ id }) => {
    const at = recent.findIndex((r) => r.id === id);
    if (at < 0) throw { code: "recent.not_found", params: {} };
    recent.splice(at, 1);
    return null;
  },
  app_get_language: () => prefs.language,
  app_set_language: ({ language }) => { prefs.language = language; return null; },
  // Pengaturan AI juga dipulihkan: scenario-settings mengganti provider, dan skenario berikutnya (mis. threads)
  // butuh provider bawaan tanpa kunci agar chat tidak terblokir "Set up AI".
  __reset_prefs: () => {
    prefs.language = null;
    state.ai = { provider: "kilo", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/free" };
    state.keys.clear();
    state.modes = [];
    return null;
  },
  __reset_deck: () => { resetDeck(); return null; },
  deck_read: ({ id }) => ({ html: fs.readFileSync(`${LIB}/${id}/index.html`, "utf8"), meta: fs.existsSync(`${LIB}/${id}/meta.json`) ? fs.readFileSync(`${LIB}/${id}/meta.json`, "utf8") : "{}" }),
  deck_write: ({ id, html }) => { fs.writeFileSync(`${LIB}/${id}/index.html`, html); drafts.delete(id); return null; },
  deck_draft_set: ({ id, html }) => { drafts.set(id, html); return null; },
  deck_draft_clear: ({ id }) => { drafts.delete(id); return null; },
  __draft: ({ id }) => drafts.get(id) ?? null,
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
  ai_modes_get: () => [...BUILTIN_MODES, ...state.modes],
  ai_modes_set: ({ custom }) => {
    if (custom.some((m) => !m.name?.trim())) throw { code: "ai.mode_invalid", params: { field: "name" } };
    state.modes = custom.map((m) => ({ ...m, builtin: false }));
    return [...BUILTIN_MODES, ...state.modes];
  },
  ai_apply_pending: () => ({ html: null, assets: [], meta: null }),
  ai_discard_pending: () => null,
  ai_has_key: ({ provider }) => state.keys.has(provider),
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
  if (path.basename(file) === "index.html") {
    // Seperti preview/infrastructure/files.rs: draft hanya disajikan untuk index.html di root deck bila diminta lewat ?draft=1.
    const id = rel.split("/")[0];
    const draft = url.searchParams.get("draft") === "1" && rel === `${id}/index.html` ? drafts.get(id) : undefined;
    return res.end(inject(draft ?? fs.readFileSync(file, "utf8"), url.searchParams.get("mode")));
  }
  res.end(fs.readFileSync(file));
}).listen(PORT, () => console.log("server up", PORT));
