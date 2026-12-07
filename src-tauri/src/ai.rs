//! Klien AI: Anthropic dan OpenAI-compatible (OpenAI, Kilo Code, OpenRouter, Ollama, kustom).
//! HTTP dilakukan dari Rust agar API key tidak pernah masuk ke webview.

use crate::deck::{self, AssetFile};
use crate::recent::Decks;
use crate::error::{AppError, AppResult};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

pub const KEYRING_SERVICE: &str = "com.presentation.ambrizals";
const AUTHORING: &str = include_str!("../../template/AUTHORING.md");
const ANTHROPIC_VERSION: &str = "2023-06-01";
const STREAM_IDLE: Duration = Duration::from_secs(120);

// ---------------------------------------------------------------- provider & settings

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Anthropic,
    OpenAi,
}

#[derive(Serialize, Clone, Debug)]
pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub base_url: &'static str,
    pub model: &'static str,
    pub key_required: bool,
    /// Daftar bawaan bila `/models` tidak bisa diambil (mis. belum ada key).
    pub models: &'static [&'static str],
    #[serde(skip)]
    pub kind: Kind,
}

pub const PRESETS: [Preset; 6] = [
    Preset { id: "anthropic", label: "Anthropic (Claude)", base_url: "https://api.anthropic.com", model: "claude-sonnet-5-5", key_required: true, models: &["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], kind: Kind::Anthropic },
    Preset { id: "kilo", label: "Kilo Code", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/efficient", key_required: false, models: &["kilo-auto/free", "kilo-auto/efficient", "anthropic/claude-opus-5.5"], kind: Kind::OpenAi },
    Preset { id: "openai", label: "OpenAI", base_url: "https://api.openai.com/v1", model: "gpt-4.1", key_required: true, models: &["gpt-4.1", "gpt-4.1-mini"], kind: Kind::OpenAi },
    Preset { id: "openrouter", label: "OpenRouter", base_url: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-4.5", key_required: true, models: &["anthropic/claude-sonnet-4.5"], kind: Kind::OpenAi },
    Preset { id: "ollama", label: "Ollama (lokal)", base_url: "http://localhost:11434/v1", model: "llama3.1", key_required: false, models: &["llama3.1"], kind: Kind::OpenAi },
    Preset { id: "custom", label: "Kustom (OpenAI-compatible)", base_url: "", model: "", key_required: false, models: &[], kind: Kind::OpenAi },
];

pub fn preset(id: &str) -> Option<&'static Preset> {
    PRESETS.iter().find(|p| p.id == id)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AiSettings {
    pub provider: String,
    pub base_url: String,
    pub model: String,
}

impl Default for AiSettings {
    fn default() -> Self {
        let p = &PRESETS[0];
        AiSettings { provider: p.id.into(), base_url: p.base_url.into(), model: p.model.into() }
    }
}

impl AiSettings {
    /// Validasi dan rapikan; mengisi base URL kosong dari preset.
    pub fn normalized(mut self) -> AppResult<Self> {
        let p = preset(&self.provider).ok_or_else(|| AppError::new("ai.unknown_provider"))?;
        self.base_url = self.base_url.trim().trim_end_matches('/').to_string();
        if self.base_url.is_empty() {
            self.base_url = p.base_url.to_string();
        }
        if self.base_url.is_empty() {
            return Err(AppError::new("ai.base_url_required"));
        }
        let url = reqwest::Url::parse(&self.base_url).map_err(|_| AppError::new("ai.base_url_invalid"))?;
        if !matches!(url.scheme(), "http" | "https") {
            return Err(AppError::new("ai.base_url_scheme"));
        }
        self.model = self.model.trim().to_string();
        if self.model.is_empty() {
            self.model = p.model.to_string();
        }
        if self.model.is_empty() {
            return Err(AppError::new("ai.model_required"));
        }
        Ok(self)
    }

    fn kind(&self) -> Kind {
        preset(&self.provider).map(|p| p.kind).unwrap_or(Kind::OpenAi)
    }

    fn url(&self, path: &str) -> String {
        let mut base = self.base_url.trim_end_matches('/').to_string();
        // Anthropic: path sudah memuat /v1.
        if self.kind() == Kind::Anthropic {
            if let Some(b) = base.strip_suffix("/v1") {
                base = b.to_string();
            }
            format!("{base}/v1{path}")
        } else {
            format!("{base}{path}")
        }
    }
}

// ---------------------------------------------------------------- API key (Keychain OS)

fn entry(provider: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("ai:{provider}")).map_err(|e| AppError::new("ai.keychain").with("detail", e))
}

pub fn get_key(provider: &str) -> Option<String> {
    entry(provider).ok()?.get_password().ok().filter(|k| !k.is_empty())
}

pub fn set_key(provider: &str, key: &str) -> AppResult<()> {
    if preset(provider).is_none() {
        return Err(AppError::new("ai.unknown_provider"));
    }
    let key = key.trim();
    if key.is_empty() || key.len() > 500 || key.chars().any(|c| c.is_control()) {
        return Err(AppError::new("ai.key_invalid"));
    }
    entry(provider)?.set_password(key).map_err(|e| AppError::new("ai.keychain").with("detail", e))
}

pub fn clear_key(provider: &str) -> AppResult<()> {
    match entry(provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::new("ai.keychain").with("detail", e)),
    }
}

// ---------------------------------------------------------------- SSE

#[derive(Debug, Default, PartialEq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

/// Parser SSE inkremental: aman terhadap chunk yang terpotong di tengah baris / karakter UTF-8.
#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
    cur: SseEvent,
    has_data: bool,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.buf.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(pos) = self.buf.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = self.buf.drain(..=pos).collect();
            // Baris berakhir di '\n' (ASCII), jadi tidak pernah memotong karakter multibyte.
            let line = String::from_utf8_lossy(&raw);
            self.line(line.trim_end_matches(['\n', '\r']), &mut out);
        }
        out
    }

    /// Kirim event terakhir yang belum ditutup baris kosong (akhir stream).
    pub fn finish(&mut self) -> Vec<SseEvent> {
        let mut out = Vec::new();
        if !self.buf.is_empty() {
            let rest = std::mem::take(&mut self.buf);
            let line = String::from_utf8_lossy(&rest).into_owned();
            self.line(line.trim_end_matches(['\n', '\r']), &mut out);
        }
        self.dispatch(&mut out);
        out
    }

    fn line(&mut self, line: &str, out: &mut Vec<SseEvent>) {
        if line.is_empty() {
            self.dispatch(out);
        } else if line.starts_with(':') {
            // komentar / keep-alive
        } else {
            let (field, value) = line.split_once(':').unwrap_or((line, ""));
            let value = value.strip_prefix(' ').unwrap_or(value);
            match field {
                "data" => {
                    if self.has_data {
                        self.cur.data.push('\n');
                    }
                    self.cur.data.push_str(value);
                    self.has_data = true;
                }
                "event" => self.cur.event = Some(value.to_string()),
                _ => {}
            }
        }
    }

    fn dispatch(&mut self, out: &mut Vec<SseEvent>) {
        if self.has_data || self.cur.event.is_some() {
            out.push(std::mem::take(&mut self.cur));
        }
        self.cur = SseEvent::default();
        self.has_data = false;
    }
}

#[derive(Debug, PartialEq)]
pub enum Item {
    Text(String),
    Stop(String),
    Fail(String),
}

fn error_text(v: &Value) -> String {
    v.get("message")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| v.as_str().map(str::to_string))
        .unwrap_or_else(|| "unknown provider error".into())
}

pub fn extract(kind: Kind, ev: &SseEvent) -> Vec<Item> {
    if ev.data.trim() == "[DONE]" {
        return vec![];
    }
    let Ok(v) = serde_json::from_str::<Value>(&ev.data) else { return vec![] };
    let mut items = Vec::new();
    if let Some(err) = v.get("error") {
        items.push(Item::Fail(error_text(err)));
        return items;
    }
    match kind {
        Kind::Anthropic => match v.get("type").and_then(Value::as_str) {
            Some("content_block_delta") => {
                if let Some(t) = v.pointer("/delta/text").and_then(Value::as_str) {
                    if !t.is_empty() {
                        items.push(Item::Text(t.to_string()));
                    }
                }
            }
            Some("message_delta") => {
                if let Some(s) = v.pointer("/delta/stop_reason").and_then(Value::as_str) {
                    items.push(Item::Stop(s.to_string()));
                }
            }
            _ => {}
        },
        Kind::OpenAi => {
            if let Some(t) = v.pointer("/choices/0/delta/content").and_then(Value::as_str) {
                if !t.is_empty() {
                    items.push(Item::Text(t.to_string()));
                }
            }
            if let Some(s) = v.pointer("/choices/0/finish_reason").and_then(Value::as_str) {
                items.push(Item::Stop(s.to_string()));
            }
        }
    }
    items
}

pub fn is_truncated(stop: Option<&str>) -> bool {
    matches!(stop, Some("max_tokens") | Some("length") | Some("max_completion_tokens"))
}

// ---------------------------------------------------------------- balasan model

#[derive(Debug, Default, PartialEq)]
pub struct Reply {
    pub explanation: String,
    pub html: Option<String>,
    pub files: Vec<AssetFile>,
    /// Ada blok kode yang tidak pernah ditutup (balasan terpotong).
    pub unclosed: bool,
}

enum Block {
    Html,
    File(String),
    Other,
}

pub fn parse_reply(text: &str) -> Reply {
    let mut reply = Reply::default();
    let mut explanation = String::new();
    let mut open: Option<(Block, String, String)> = None; // (jenis, isi, baris pembuka)

    for line in text.split_inclusive('\n') {
        let trimmed = line.trim();
        match &mut open {
            None => {
                if let Some(info) = trimmed.strip_prefix("```") {
                    let info = info.trim();
                    let kind = if info.eq_ignore_ascii_case("html") && reply.html.is_none() {
                        Block::Html
                    } else if let Some(path) = info.strip_prefix("file:") {
                        Block::File(path.trim().to_string())
                    } else {
                        Block::Other
                    };
                    open = Some((kind, String::new(), line.to_string()));
                } else {
                    explanation.push_str(line);
                }
            }
            Some((kind, body, opener)) => {
                if trimmed == "```" {
                    match kind {
                        Block::Html => reply.html = Some(std::mem::take(body)),
                        Block::File(path) => {
                            reply.files.push(AssetFile { path: std::mem::take(path), content: std::mem::take(body) })
                        }
                        Block::Other => {
                            explanation.push_str(opener);
                            explanation.push_str(body);
                            explanation.push_str(line);
                        }
                    }
                    open = None;
                } else {
                    body.push_str(line);
                }
            }
        }
    }
    if let Some((kind, body, opener)) = open {
        reply.unclosed = true;
        match kind {
            Block::Html => reply.html = Some(body),
            Block::File(_) => {}
            Block::Other => {
                explanation.push_str(&opener);
                explanation.push_str(&body);
            }
        }
    }
    reply.explanation = explanation.trim().to_string();
    reply
}

/// Pastikan balasan layak menimpa index.html.
pub fn validate_html(reply: &Reply, stop: Option<&str>) -> AppResult<()> {
    if reply.unclosed || is_truncated(stop) {
        return Err(AppError::new("ai.truncated"));
    }
    let Some(html) = &reply.html else {
        return Err(AppError::new("ai.no_html"));
    };
    let lower = html.to_ascii_lowercase();
    if !lower.contains("</html>") {
        return Err(AppError::new("ai.html_incomplete"));
    }
    if !(lower.contains("class=\"slide") || lower.contains("class='slide")) {
        return Err(AppError::new("ai.no_slide"));
    }
    Ok(())
}

pub struct Applied {
    pub html: String,
    pub assets: Vec<String>,
}

/// Validasi, simpan aset, lalu tulis index.html (dengan snapshot). Gagal = tidak ada perubahan pada index.html.
pub fn apply_reply(decks: &Decks, id: &str, reply: Reply, stop: Option<&str>) -> AppResult<Applied> {
    validate_html(&reply, stop)?;
    let assets = deck::write_assets(decks, id, &reply.files)?;
    let html = reply.html.unwrap_or_default();
    deck::write(decks, id, &html, "ai")?;
    Ok(Applied { html, assets })
}

// ---------------------------------------------------------------- prompt

/// Nama bahasa UI untuk petunjuk di system prompt.
fn language_name(code: &str) -> &'static str {
    match code {
        "id" => "Indonesian",
        _ => "English",
    }
}

pub fn system_prompt(lang: &str) -> String {
    let ui = language_name(lang);
    format!(
        "You are a presentation author inside a desktop app. You create and edit slide decks as a single self-contained \
HTML file (`index.html`) built on the template engine below. Reply in the same language the user writes in; \
if the user's language is unclear, use {ui} (the app interface language). Write slide text in the language of the request.\n\n\
# Decide the intent first\n\
- QUESTION, explanation, advice, review, or discussion about the deck (including \"what do you think\", \"how do I\", \"can you explain\") \
-> answer in plain text ONLY. Do NOT output an ```html block or ```file: blocks, and do not modify the deck. If you need to show code, \
use a fence that is not ```html or ```file:.\n\
- Vague or hypothetical wording (\"what if slide 2 were more colorful?\") is a question: say what you would change and ask the user to confirm. \
Do not change anything yet.\n\
- Only an explicit request to create or change the deck (\"make\", \"add\", \"change\", \"fix\", \"remove\", \"buat\", \"tambah\", \"ubah\", \"hapus\") is a CHANGE.\n\
The message you receive also carries a MODE line; obey it. In ASK mode never change the deck, whatever the wording.\n\n\
# Output format for a CHANGE (strict)\n\
1. Start with a SHORT explanation (1-4 sentences) of what you did.\n\
2. Then output the COMPLETE new `index.html` in exactly ONE fenced block opened with ```html and closed with ```. \
Never output partial files, diffs, or placeholders like \"... rest unchanged\" - always the whole document, because it replaces the file.\n\
3. Extra files (for example SVG illustrations) go in separate blocks opened with ```file:assets/<name>.<ext> \
(allowed extensions: svg, css, js, json, txt; each under 200 KB). Reference them from the HTML with relative paths (assets/<name>).\n\
4. Keep the template engine (CSS + script) intact unless asked to change it. When editing an existing deck, change only what \
was requested and preserve everything else (content, ids, state keys, styling).\n\
5. Everything must work offline: no CDN links, no external URLs, no remote fonts or images. Use inline SVG, emoji, or file blocks for visuals.\n\
6. Do not wrap the explanation in headings; output nothing after the closing fence.\n\n\
# Authoring guide (follow it)\n{AUTHORING}\n\n\
# Reference template (the engine you must keep)\n```html\n{template}\n```\n",
        template = deck::TEMPLATE_HTML
    )
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatMsg {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Hanya menjawab; deck tidak pernah diubah.
    Ask,
    /// Boleh mengubah deck bila pesan memang meminta perubahan.
    Edit,
}

pub enum Outcome {
    Answer(String),
    Apply(Reply),
}

/// Tentukan apakah balasan hanya jawaban atau perubahan yang harus diterapkan.
pub fn decide(mode: Mode, text: &str) -> Outcome {
    if mode == Mode::Ask {
        return Outcome::Answer(text.trim().to_string());
    }
    let reply = parse_reply(text);
    if reply.html.is_none() && reply.files.is_empty() && !reply.unclosed {
        let t = if reply.explanation.is_empty() { text.trim().to_string() } else { reply.explanation };
        return Outcome::Answer(t);
    }
    Outcome::Apply(reply)
}

/// Susun pesan akhir: riwayat singkat + instruksi terbaru dengan index.html saat ini sebagai konteks.
/// Batas pengaman jumlah pesan riwayat. Anggaran konteks yang sebenarnya dijaga frontend (ringkasan/pemadatan).
const MAX_HISTORY: usize = 60;

pub fn build_messages(history: &[ChatMsg], prompt: &str, current_html: &str, mode: Mode, summary: Option<&str>) -> Vec<ChatMsg> {
    let mut msgs: Vec<ChatMsg> = history
        .iter()
        .filter(|m| (m.role == "user" || m.role == "assistant") && !m.content.trim().is_empty())
        .cloned()
        .collect();
    // Pengaman: batasi jumlah pesan, dan riwayat harus diawali pesan user.
    if msgs.len() > MAX_HISTORY {
        msgs = msgs.split_off(msgs.len() - MAX_HISTORY);
    }
    while msgs.first().is_some_and(|m| m.role != "user") {
        msgs.remove(0);
    }
    // Susunan peran harus bergantian dan berakhir di assistant sebelum pesan baru.
    let mut clean: Vec<ChatMsg> = Vec::new();
    for m in msgs {
        if clean.last().is_some_and(|l| l.role == m.role) {
            clean.pop();
        }
        clean.push(m);
    }
    if clean.last().is_some_and(|l| l.role == "user") {
        clean.pop();
    }
    let directive = match mode {
        Mode::Ask => "MODE: ASK. Answer only. Do NOT output an ```html block or ```file: blocks and do not modify the deck, even if the wording sounds like a request.",
        Mode::Edit => "MODE: EDIT. If this message explicitly asks to create or change the deck, output the full new index.html as specified. If it is a question or discussion, answer in plain text only without any ```html block.",
    };
    // Ringkasan percakapan lama ikut di pesan terbaru, sehingga susunan peran tidak terganggu.
    let earlier = match summary.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => format!("[Earlier conversation, condensed]\n{t}\n\n[Current request]\n"),
        None => String::new(),
    };
    clean.push(ChatMsg {
        role: "user".into(),
        content: format!("{earlier}{prompt}\n\n---\n{directive}\n\nCurrent index.html (reference):\n```html\n{current_html}\n```"),
    });
    clean
}

// ---------------------------------------------------------------- pemadatan konteks (compact)

const COMPACT_MSG_CHARS: usize = 4000;

pub fn compact_system() -> &'static str {
    "You condense a conversation between a user and an AI assistant that authors HTML slide decks. \
Write a compact memory the assistant can rely on in later turns, as a short bullet list.\n\
Include: the user's goals and audience; decisions and style preferences; what was already created or changed in the deck \
(slides, themes, assets) at a high level; open requests and constraints.\n\
Exclude: greetings, apologies, code, and full HTML. When a previous summary is given, fold the new turns into it \
and keep it consistent (it replaces the old one).\n\
Use at most about 250 words, in the same language the conversation uses. Output only the summary."
}

fn clip(text: &str, max: usize) -> String {
    let t = text.trim();
    if t.chars().count() <= max {
        return t.to_string();
    }
    let head: String = t.chars().take(max).collect();
    format!("{head} [...]")
}

/// Satu pesan user berisi transkrip yang akan diringkas (plus ringkasan lama bila ada).
pub fn compact_messages(prev: Option<&str>, msgs: &[ChatMsg]) -> Vec<ChatMsg> {
    let mut body = String::new();
    if let Some(p) = prev.map(str::trim).filter(|p| !p.is_empty()) {
        body.push_str(&format!("Previous summary:\n{p}\n\n"));
    }
    body.push_str("Conversation turns to fold in:\n");
    for m in msgs.iter().filter(|m| (m.role == "user" || m.role == "assistant") && !m.content.trim().is_empty()) {
        body.push_str(&format!("\n[{}]\n{}\n", m.role, clip(&m.content, COMPACT_MSG_CHARS)));
    }
    vec![ChatMsg { role: "user".into(), content: body }]
}

/// Ambil teks jawaban dari respons non-stream (Anthropic: `content[].text`; OpenAI: `choices[0].message.content`).
pub fn parse_completion(kind: Kind, body: &str) -> AppResult<String> {
    let v: Value = serde_json::from_str(body).map_err(|_| AppError::new("ai.unreadable_response"))?;
    if let Some(err) = v.get("error") {
        return Err(AppError::new("ai.provider_error").with("detail", error_text(err)));
    }
    let text = match kind {
        Kind::Anthropic => v
            .get("content")
            .and_then(Value::as_array)
            .map(|parts| parts.iter().filter_map(|p| p.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
            .unwrap_or_default(),
        Kind::OpenAi => v.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or_default().to_string(),
    };
    let text = text.trim().to_string();
    if text.is_empty() { Err(AppError::new("ai.empty_response")) } else { Ok(text) }
}

/// Permintaan non-stream, mengembalikan teks jawaban.
pub async fn complete(s: &AiSettings, system: &str, messages: &[ChatMsg], max_tokens: u32) -> AppResult<String> {
    let key = key_for(s)?;
    let c = client()?;
    let resp = request(&c, s, key.as_deref(), system, messages, max_tokens, false)
        .timeout(Duration::from_secs(90))
        .send()
        .await
        .map_err(net_error)?;
    let status = resp.status();
    let body = resp.text().await.map_err(net_error)?;
    if !status.is_success() {
        return Err(friendly_error(status.as_u16(), &body));
    }
    parse_completion(s.kind(), &body)
}

pub async fn compact(s: &AiSettings, prev: Option<&str>, msgs: &[ChatMsg]) -> AppResult<String> {
    if !msgs.iter().any(|m| !m.content.trim().is_empty()) {
        return Err(AppError::new("ai.nothing_to_compact"));
    }
    complete(s, compact_system(), &compact_messages(prev, msgs), 1024).await
}

// ---------------------------------------------------------------- HTTP

/// Galat HTTP dari penyedia -> kode berdasarkan status, dengan `detail` apa adanya dari penyedia (tidak diterjemahkan).
pub fn friendly_error(status: u16, body: &str) -> AppError {
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("error").map(error_text))
        .unwrap_or_else(|| body.chars().take(200).collect());
    let code = match status {
        401 | 403 => "ai.http_auth",
        404 => "ai.http_not_found",
        408 | 504 => "ai.http_timeout",
        413 => "ai.http_too_large",
        429 => "ai.http_rate_limit",
        500..=599 => "ai.http_server",
        _ => "ai.http_other",
    };
    AppError::new(code).with("status", status).with("detail", detail.trim())
}

fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(AppError::io)
}

fn net_error(e: reqwest::Error) -> AppError {
    if e.is_connect() || e.is_timeout() {
        AppError::new("ai.network_unreachable")
    } else {
        AppError::new("ai.network_failed").with("detail", e.without_url())
    }
}

fn request(
    c: &reqwest::Client,
    s: &AiSettings,
    key: Option<&str>,
    system: &str,
    messages: &[ChatMsg],
    max_tokens: u32,
    stream: bool,
) -> reqwest::RequestBuilder {
    match s.kind() {
        Kind::Anthropic => c
            .post(s.url("/messages"))
            .header("x-api-key", key.unwrap_or_default())
            .header("anthropic-version", ANTHROPIC_VERSION)
            .json(&json!({ "model": s.model, "max_tokens": max_tokens, "system": system, "messages": messages, "stream": stream })),
        Kind::OpenAi => {
            let mut all = vec![json!({ "role": "system", "content": system })];
            all.extend(messages.iter().map(|m| json!({ "role": m.role, "content": m.content })));
            // OpenAI resmi kini memakai max_completion_tokens; gateway lain masih max_tokens.
            let limit_field = if s.provider == "openai" { "max_completion_tokens" } else { "max_tokens" };
            let mut body = json!({ "model": s.model, "messages": all, "stream": stream });
            body[limit_field] = json!(max_tokens);
            let mut rb = c.post(s.url("/chat/completions")).json(&body);
            if let Some(k) = key {
                rb = rb.bearer_auth(k);
            }
            rb
        }
    }
}

fn max_tokens_for(s: &AiSettings) -> u32 {
    if s.kind() == Kind::Anthropic { 32_000 } else { 16_000 }
}

fn key_for(s: &AiSettings) -> AppResult<Option<String>> {
    let p = preset(&s.provider).ok_or_else(|| AppError::new("ai.unknown_provider"))?;
    let key = get_key(&s.provider);
    if p.key_required && key.is_none() {
        return Err(AppError::new("ai.key_missing"));
    }
    Ok(key)
}

/// Stream satu permintaan; `on_delta` dipanggil untuk tiap potongan teks. Mengembalikan (teks, stop_reason).
pub async fn stream_chat(
    s: &AiSettings,
    system: &str,
    messages: &[ChatMsg],
    mut on_delta: impl FnMut(&str),
) -> AppResult<(String, Option<String>)> {
    let key = key_for(s)?;
    let c = client()?;
    let resp = request(&c, s, key.as_deref(), system, messages, max_tokens_for(s), true)
        .send()
        .await
        .map_err(net_error)?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(friendly_error(status.as_u16(), &body));
    }
    let kind = s.kind();
    let mut parser = SseParser::default();
    let mut text = String::new();
    let mut stop: Option<String> = None;
    let mut stream = resp.bytes_stream();
    let mut handle = |events: Vec<SseEvent>, text: &mut String, stop: &mut Option<String>| -> AppResult<()> {
        for ev in events {
            for item in extract(kind, &ev) {
                match item {
                    Item::Text(t) => {
                        on_delta(&t);
                        text.push_str(&t);
                    }
                    Item::Stop(r) => *stop = Some(r),
                    Item::Fail(m) => return Err(AppError::new("ai.provider_error").with("detail", m)),
                }
            }
        }
        Ok(())
    };
    loop {
        match tokio::time::timeout(STREAM_IDLE, stream.next()).await {
            Err(_) => return Err(AppError::new("ai.stream_stalled")),
            Ok(None) => break,
            Ok(Some(Err(e))) => return Err(net_error(e)),
            Ok(Some(Ok(chunk))) => handle(parser.push(&chunk), &mut text, &mut stop)?,
        }
    }
    handle(parser.finish(), &mut text, &mut stop)?;
    if text.is_empty() {
        return Err(AppError::new("ai.empty_response"));
    }
    Ok((text, stop))
}

/// Uji koneksi + key + model dengan permintaan kecil non-stream.
/// Hasil uji koneksi yang berhasil; kalimatnya dirangkai di frontend (diterjemahkan).
#[derive(serde::Serialize)]
pub struct Connection {
    pub base_url: String,
    pub model: String,
}

pub async fn test_connection(s: &AiSettings) -> AppResult<Connection> {
    let key = key_for(s)?;
    let c = client()?;
    let msgs = [ChatMsg { role: "user".into(), content: "Reply with the single word: OK".into() }];
    let resp = request(&c, s, key.as_deref(), "You are a connectivity test.", &msgs, 16, false)
        .timeout(Duration::from_secs(45))
        .send()
        .await
        .map_err(net_error)?;
    let status = resp.status();
    let body = resp.text().await.map_err(net_error)?;
    if !status.is_success() {
        return Err(friendly_error(status.as_u16(), &body));
    }
    Ok(Connection { base_url: s.base_url.clone(), model: s.model.clone() })
}

/// Sisakan model yang layak untuk menulis teks/HTML (buang embedding, gambar, suara, dst).
pub fn is_chat_model(provider: &str, m: &Value) -> bool {
    let Some(id) = m.get("id").and_then(Value::as_str) else { return false };
    if let Some(out) = m.pointer("/architecture/output_modalities").and_then(Value::as_array) {
        if !out.iter().any(|x| x.as_str() == Some("text")) {
            return false;
        }
    }
    if provider == "openai" {
        let l = id.to_ascii_lowercase();
        const SKIP: [&str; 10] = ["embedding", "tts", "whisper", "dall-e", "moderation", "image", "audio", "realtime", "transcribe", "search"];
        return !SKIP.iter().any(|w| l.contains(w));
    }
    true
}

/// Daftar model dari endpoint `/models` (Anthropic, OpenAI-compatible, Kilo).
pub async fn list_models(s: &AiSettings) -> AppResult<Vec<String>> {
    let key = get_key(&s.provider);
    let c = client()?;
    let mut rb = c.get(s.url("/models")).timeout(Duration::from_secs(20));
    rb = match s.kind() {
        Kind::Anthropic => rb
            .header("x-api-key", key.as_deref().unwrap_or_default())
            .header("anthropic-version", ANTHROPIC_VERSION)
            .query(&[("limit", "100")]),
        Kind::OpenAi => match key.as_deref() {
            Some(k) => rb.bearer_auth(k),
            None => rb,
        },
    };
    let resp = rb.send().await.map_err(net_error)?;
    let status = resp.status();
    let body = resp.text().await.map_err(net_error)?;
    if !status.is_success() {
        return Err(friendly_error(status.as_u16(), &body));
    }
    let v: Value = serde_json::from_str(&body).map_err(|_| AppError::new("ai.models_unreadable"))?;
    let mut ids: Vec<String> = v
        .get("data")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter(|m| is_chat_model(&s.provider, m)).filter_map(|m| m.get("id").and_then(Value::as_str).map(String::from)).collect())
        .unwrap_or_default();
    ids.sort();
    ids.dedup();
    Ok(ids)
}

// ---------------------------------------------------------------- job (pembatalan)

#[derive(Default)]
pub struct AiJobs(pub Mutex<HashMap<String, futures_util::future::AbortHandle>>);

impl AiJobs {
    /// Daftarkan pekerjaan SEBELUM pekerjaan awal (baca deck, pengaturan) agar Stop yang datang lebih
    /// awal tetap berefek: pekerjaan yang dibungkus `Abortable` dengan registrasi ini langsung batal.
    pub fn register(&self, request_id: &str) -> futures_util::future::AbortRegistration {
        let (handle, reg) = futures_util::future::AbortHandle::new_pair();
        self.0.lock().unwrap().insert(request_id.to_string(), handle);
        reg
    }

    pub fn finish(&self, request_id: &str) {
        self.0.lock().unwrap().remove(request_id);
    }

    pub fn cancel(&self, request_id: &str) {
        if let Some(h) = self.0.lock().unwrap().remove(request_id) {
            h.abort();
        }
    }
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_before_work_starts_aborts_the_job() {
        use futures_util::future::{pending, Abortable};
        let jobs = AiJobs::default();
        let reg = jobs.register("r1");
        jobs.cancel("r1"); // Stop datang saat pekerjaan awal masih berjalan
        let out = tauri::async_runtime::block_on(Abortable::new(pending::<()>(), reg));
        assert!(out.is_err(), "pekerjaan yang dibatalkan lebih awal harus langsung berhenti");
        assert!(jobs.0.lock().unwrap().is_empty());
    }

    #[test]
    fn finish_removes_the_job_and_cancel_of_unknown_id_is_a_no_op() {
        let jobs = AiJobs::default();
        let _reg = jobs.register("r2");
        jobs.finish("r2");
        assert!(jobs.0.lock().unwrap().is_empty());
        jobs.cancel("nope");
    }
    use tempfile::tempdir;

    fn ev(data: &str) -> SseEvent {
        SseEvent { event: None, data: data.into() }
    }

    #[test]
    fn sse_handles_split_chunks_and_multibyte() {
        let mut p = SseParser::default();
        let full = "data: {\"a\":\"héllo 世界\"}\n\ndata: [DONE]\n\n".as_bytes().to_vec();
        let mut got = Vec::new();
        // potong per 1 byte: termasuk di tengah karakter UTF-8
        for b in &full {
            got.extend(p.push(&[*b]));
        }
        assert_eq!(got, vec![ev("{\"a\":\"héllo 世界\"}"), ev("[DONE]")]);
    }

    #[test]
    fn sse_crlf_comments_event_names_and_multiline_data() {
        let mut p = SseParser::default();
        let out = p.push(b": keep-alive\r\nevent: content_block_delta\r\ndata: one\r\ndata: two\r\n\r\n");
        assert_eq!(out, vec![SseEvent { event: Some("content_block_delta".into()), data: "one\ntwo".into() }]);
    }

    #[test]
    fn sse_finish_flushes_unterminated_event() {
        let mut p = SseParser::default();
        assert!(p.push(b"data: tail").is_empty());
        assert_eq!(p.finish(), vec![ev("tail")]);
    }

    #[test]
    fn extracts_anthropic_events() {
        let d = ev(r#"{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hai"}}"#);
        assert_eq!(extract(Kind::Anthropic, &d), vec![Item::Text("Hai".into())]);
        let m = ev(r#"{"type":"message_delta","delta":{"stop_reason":"max_tokens"}}"#);
        assert_eq!(extract(Kind::Anthropic, &m), vec![Item::Stop("max_tokens".into())]);
        let e = ev(r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#);
        assert_eq!(extract(Kind::Anthropic, &e), vec![Item::Fail("Overloaded".into())]);
        assert!(extract(Kind::Anthropic, &ev(r#"{"type":"ping"}"#)).is_empty());
    }

    #[test]
    fn extracts_openai_events() {
        let d = ev(r#"{"choices":[{"delta":{"content":"Hai"},"finish_reason":null}]}"#);
        assert_eq!(extract(Kind::OpenAi, &d), vec![Item::Text("Hai".into())]);
        let f = ev(r#"{"choices":[{"delta":{},"finish_reason":"length"}]}"#);
        assert_eq!(extract(Kind::OpenAi, &f), vec![Item::Stop("length".into())]);
        assert!(extract(Kind::OpenAi, &ev("[DONE]")).is_empty());
        let e = ev(r#"{"error":{"message":"bad key"}}"#);
        assert_eq!(extract(Kind::OpenAi, &e), vec![Item::Fail("bad key".into())]);
        // delta tanpa content (mis. reasoning) diabaikan
        assert!(extract(Kind::OpenAi, &ev(r#"{"choices":[{"delta":{"reasoning_content":"x"}}]}"#)).is_empty());
    }

    const HTML: &str = "<!doctype html><html><body><section class=\"slide\">x</section></body></html>";

    #[test]
    fn parses_html_and_file_blocks() {
        let text = format!("Siap!\n\n```html\n{HTML}\n```\n\n```file:assets/a.svg\n<svg/>\n```\n");
        let r = parse_reply(&text);
        assert_eq!(r.explanation, "Siap!");
        assert_eq!(r.html.as_deref(), Some(format!("{HTML}\n").as_str()));
        assert_eq!(r.files.len(), 1);
        assert_eq!(r.files[0].path, "assets/a.svg");
        assert!(!r.unclosed);
        assert!(validate_html(&r, Some("end_turn")).is_ok());
    }

    #[test]
    fn unclosed_block_and_truncation_are_rejected() {
        let r = parse_reply("ok\n```html\n<html><section class=\"slide\">");
        assert!(r.unclosed);
        assert!(validate_html(&r, None).is_err());
        let full = parse_reply(&format!("```html\n{HTML}\n```"));
        assert!(validate_html(&full, Some("max_tokens")).is_err());
        assert!(validate_html(&full, Some("length")).is_err());
    }

    #[test]
    fn missing_or_incomplete_html_is_rejected() {
        assert!(validate_html(&parse_reply("hanya teks"), None).is_err());
        assert!(validate_html(&parse_reply("```html\n<section class=\"slide\">x</section>\n```"), None).is_err());
        assert!(validate_html(&parse_reply("```html\n<html></html>\n```"), None).is_err());
    }

    #[test]
    fn other_blocks_stay_in_explanation_and_second_html_ignored() {
        let r = parse_reply(&format!("Lihat:\n```text\ncontoh\n```\n```html\n{HTML}\n```\n```html\nlain\n```\n"));
        assert!(r.explanation.contains("contoh"));
        assert!(r.html.unwrap().contains("section"));
    }

    #[test]
    fn apply_reply_writes_html_and_assets_but_rejects_bad_paths() {
        let root = tempdir().unwrap();
        let decks = Decks::default();
        let id = deck::create_registered(&decks, root.path(), "Uji", "en");
        let ok = parse_reply(&format!("x\n```html\n{HTML}\n```\n```file:assets/z.svg\n<svg/>\n```"));
        let applied = apply_reply(&decks, &id, ok, Some("end_turn")).unwrap();
        assert_eq!(applied.assets, vec!["assets/z.svg"]);
        assert!(deck::read(&decks, &id).unwrap().html.contains("section"));
        assert!(deck::deck_dir(&decks, &id).unwrap().join("assets/z.svg").is_file());
        assert_eq!(deck::history(&decks, &id).unwrap().len(), 1);

        let before = deck::read(&decks, &id).unwrap().html;
        let evil = parse_reply(&format!("```html\n{HTML} <!--2-->\n```\n```file:../../x.svg\n<svg/>\n```"));
        assert!(apply_reply(&decks, &id, evil, None).is_err());
        let exe = parse_reply(&format!("```html\n{HTML} <!--3-->\n```\n```file:assets/run.exe\nx\n```"));
        assert!(apply_reply(&decks, &id, exe, None).is_err());
        assert_eq!(deck::read(&decks, &id).unwrap().html, before);
    }

    #[test]
    fn build_messages_appends_context_and_keeps_roles_alternating() {
        let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
        let hist = vec![h("assistant", "stray"), h("user", "a"), h("assistant", "b"), h("user", "c")];
        let m = build_messages(&hist, "baru", "<html/>", Mode::Edit, None);
        let roles: Vec<_> = m.iter().map(|x| x.role.as_str()).collect();
        assert_eq!(roles, vec!["user", "assistant", "user"]);
        assert!(m.last().unwrap().content.contains("baru") && m.last().unwrap().content.contains("<html/>"));
        assert_eq!(build_messages(&[], "p", "h", Mode::Edit, None).len(), 1);
        let long: Vec<_> = (0..200).map(|i| h(if i % 2 == 0 { "user" } else { "assistant" }, "x")).collect();
        let capped = build_messages(&long, "p", "h", Mode::Edit, None);
        assert!(capped.len() <= MAX_HISTORY + 1 && capped[0].role == "user");
    }

    #[test]
    fn settings_validation_and_urls() {
        let s = |p: &str, b: &str, m: &str| AiSettings { provider: p.into(), base_url: b.into(), model: m.into() }.normalized();
        let kilo = s("kilo", "", "").unwrap();
        assert_eq!(kilo.base_url, "https://api.kilo.ai/api/gateway");
        assert_eq!(kilo.model, "kilo-auto/efficient");
        assert_eq!(kilo.url("/chat/completions"), "https://api.kilo.ai/api/gateway/chat/completions");
        let an = s("anthropic", "https://api.anthropic.com/v1/", "m").unwrap();
        assert_eq!(an.url("/messages"), "https://api.anthropic.com/v1/messages");
        assert!(s("custom", "", "x").is_err());
        assert!(s("custom", "ftp://x", "x").is_err());
        assert!(s("custom", "http://localhost:1234/v1", "").is_err());
        assert!(s("nope", "https://x", "m").is_err());
    }

    #[test]
    fn friendly_errors_map_status_to_codes_and_keep_provider_detail() {
        let e = friendly_error(401, r#"{"error":{"message":"invalid x-api-key"}}"#);
        assert_eq!(e.code, "ai.http_auth");
        assert_eq!((e.param("status"), e.param("detail")), (Some("401"), Some("invalid x-api-key")));
        assert_eq!(friendly_error(403, "").code, "ai.http_auth");
        assert_eq!(friendly_error(429, "").code, "ai.http_rate_limit");
        assert_eq!(friendly_error(404, "not json").code, "ai.http_not_found");
        assert_eq!(friendly_error(404, "not json").param("detail"), Some("not json"));
        assert_eq!(friendly_error(503, "").code, "ai.http_server");
        assert_eq!(friendly_error(504, "").code, "ai.http_timeout");
        assert_eq!(friendly_error(413, "").code, "ai.http_too_large");
        assert_eq!(friendly_error(418, "").code, "ai.http_other");
    }

    /// Jaringan nyata: `cargo test live_kilo -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_kilo_end_to_end() {
        let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
            .normalized()
            .unwrap();
        let root = tempdir().unwrap();
        let decks = Decks::default();
        let id = deck::create_registered(&decks, root.path(), "Uji Live", "en");
        let current = deck::read(&decks, &id).unwrap().html;
        let msgs = build_messages(&[], "Buat presentasi 3 slide singkat tentang kucing untuk anak-anak.", &current, Mode::Edit, None);
        let mut chars = 0usize;
        let (text, stop) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |t| chars += t.len()))
            .expect("stream");
        println!("stop={stop:?} chars={chars} total={}", text.len());
        let reply = parse_reply(&text);
        println!("explanation: {}", reply.explanation);
        let applied = apply_reply(&decks, &id, reply, stop.as_deref());
        println!("apply: {:?}", applied.as_ref().map(|a| (a.html.len(), a.assets.clone())));
        applied.expect("apply");
    }

    #[test]
    fn ask_mode_never_applies_even_if_model_returns_html() {
        let text = format!("Begini caranya:\n```html\n{HTML}\n```");
        match decide(Mode::Ask, &text) {
            Outcome::Answer(t) => assert!(t.contains("Begini caranya") && t.contains("section")),
            Outcome::Apply(_) => panic!("ask mode must not apply"),
        }
    }

    #[test]
    fn edit_mode_plain_answer_is_not_an_error_or_a_change() {
        assert!(matches!(decide(Mode::Edit, "Slide 2 menjelaskan variabel."), Outcome::Answer(t) if t.contains("variabel")));
        // jawaban dengan contoh kode non-html tetap jawaban
        assert!(matches!(decide(Mode::Edit, "Contoh:\n```text\nx = 1\n```"), Outcome::Answer(t) if t.contains("x = 1")));
    }

    #[test]
    fn edit_mode_with_html_or_unclosed_block_is_applied_path() {
        let ok = format!("Siap\n```html\n{HTML}\n```");
        assert!(matches!(decide(Mode::Edit, &ok), Outcome::Apply(r) if r.html.is_some()));
        // terpotong di tengah blok html: harus ke jalur apply agar ditolak, bukan dianggap jawaban
        assert!(matches!(decide(Mode::Edit, "ok\n```html\n<html>"), Outcome::Apply(r) if r.unclosed));
    }

    #[test]
    fn prompts_carry_mode_directive_and_intent_rules() {
        let ask = build_messages(&[], "apa itu slide 2?", "<html/>", Mode::Ask, None);
        assert!(ask[0].content.contains("MODE: ASK"));
        let edit = build_messages(&[], "ubah warna", "<html/>", Mode::Edit, None);
        assert!(edit[0].content.contains("MODE: EDIT"));
        assert!(system_prompt("en").contains("Decide the intent first"));
    }

    #[test]
    fn summary_goes_into_the_last_message_and_keeps_roles_alternating() {
        let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
        let hist = vec![h("user", "a"), h("assistant", "b")];
        let m = build_messages(&hist, "lanjut", "<html/>", Mode::Edit, Some("  * user suka tema ceria  "));
        let roles: Vec<_> = m.iter().map(|x| x.role.as_str()).collect();
        assert_eq!(roles, vec!["user", "assistant", "user"]);
        let last = &m.last().unwrap().content;
        assert!(last.starts_with("[Earlier conversation, condensed]\n* user suka tema ceria\n"));
        assert!(last.contains("[Current request]\nlanjut"));
        // tanpa ringkasan / ringkasan kosong: tidak ada blok tambahan
        for none in [None, Some("   ")] {
            let m = build_messages(&hist, "lanjut", "<html/>", Mode::Edit, none);
            assert!(m.last().unwrap().content.starts_with("lanjut"));
        }
    }

    #[test]
    fn compact_messages_fold_previous_summary_and_clip_long_turns() {
        let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
        let long = "x".repeat(COMPACT_MSG_CHARS + 500);
        let m = compact_messages(Some("ringkasan lama"), &[h("user", "buat 5 slide"), h("assistant", &long), h("system", "abaikan"), h("user", "  ")]);
        assert_eq!(m.len(), 1);
        let body = &m[0].content;
        assert!(body.starts_with("Previous summary:\nringkasan lama"));
        assert!(body.contains("[user]\nbuat 5 slide") && body.contains("[assistant]"));
        assert!(body.contains("[...]") && body.len() < COMPACT_MSG_CHARS + 600);
        assert!(!body.contains("abaikan"));
        assert!(!compact_messages(None, &[h("user", "a")])[0].content.contains("Previous summary"));
        assert!(compact_system().contains("250 words"));
    }

    #[test]
    fn parses_non_stream_completions_for_both_providers() {
        let an = r#"{"content":[{"type":"text","text":"Halo "},{"type":"text","text":"dunia"}],"stop_reason":"end_turn"}"#;
        assert_eq!(parse_completion(Kind::Anthropic, an).unwrap(), "Halo dunia");
        let oa = r#"{"choices":[{"message":{"role":"assistant","content":"  Ringkasan  "}}]}"#;
        assert_eq!(parse_completion(Kind::OpenAi, oa).unwrap(), "Ringkasan");
        assert!(parse_completion(Kind::OpenAi, r#"{"choices":[{"message":{"content":null,"reasoning":"x"}}]}"#).is_err());
        assert!(parse_completion(Kind::Anthropic, r#"{"content":[]}"#).is_err());
        let err = parse_completion(Kind::OpenAi, r#"{"error":{"message":"quota"}}"#).unwrap_err();
        assert_eq!((err.code, err.param("detail")), ("ai.provider_error", Some("quota")));
        assert!(parse_completion(Kind::OpenAi, "bukan json").is_err());
    }

    #[test]
    fn model_list_filter() {
        let m = |v: Value| is_chat_model("openai", &v);
        assert!(m(json!({"id": "gpt-4.1"})));
        assert!(!m(json!({"id": "text-embedding-3-small"})));
        assert!(!m(json!({"id": "gpt-4o-mini-tts"})));
        assert!(!m(json!({"id": "gpt-image-1"})));
        let kilo = |v: Value| is_chat_model("kilo", &v);
        assert!(kilo(json!({"id": "a/b", "architecture": {"output_modalities": ["text"]}})));
        assert!(!kilo(json!({"id": "a/img", "architecture": {"output_modalities": ["image"]}})));
        assert!(kilo(json!({"id": "plain"})));
        assert!(!kilo(json!({"name": "no id"})));
    }

    #[test]
    fn presets_have_fallback_models_matching_defaults() {
        for p in PRESETS.iter().filter(|p| !p.model.is_empty()) {
            assert!(p.models.contains(&p.model), "{}", p.id);
        }
    }

    /// `cargo test live_kilo_compact -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_kilo_compact() {
        let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
            .normalized()
            .unwrap();
        let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
        let convo = vec![
            h("user", "Buatkan presentasi tentang tata surya untuk anak kelas 3 SD. Pakai warna ceria dan huruf besar."),
            h("assistant", "Sudah saya buat 5 slide: judul, matahari, planet dalam, planet luar, penutup. Tema oranye dan biru muda."),
            h("user", "Tambahkan slide kuis di akhir dengan 3 pertanyaan pilihan ganda. Jangan pakai istilah rumit."),
            h("assistant", "Slide kuis sudah ditambahkan setelah penutup dengan 3 pertanyaan sederhana."),
        ];
        let summary = tauri::async_runtime::block_on(compact(&settings, None, &convo)).expect("compact");
        println!("RINGKASAN:\n{summary}");
        assert!(summary.len() > 40 && summary.len() < 2500);
        let lower = summary.to_lowercase();
        assert!(lower.contains("tata surya") || lower.contains("planet"), "topik hilang");
        // Dipakai di giliran berikutnya: pertanyaan tentang konteks harus terjawab dari ringkasan saja.
        let msgs = build_messages(&[], "Ingat tidak, kita sedang membuat presentasi tentang apa dan untuk siapa? Jawab satu kalimat.", "<html></html>", Mode::Ask, Some(&summary));
        let (answer, _) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |_| {})).expect("stream");
        println!("JAWABAN:\n{answer}");
        let a = answer.to_lowercase();
        assert!(a.contains("tata surya") || a.contains("planet"), "model tidak memakai ringkasan");
    }

    /// `cargo test live_kilo_intent -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_kilo_intent() {
        let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
            .normalized()
            .unwrap();
        let root = tempdir().unwrap();
        let decks = Decks::default();
        let id = deck::create_registered(&decks, root.path(), "Uji Intent", "en");
        let html = deck::read(&decks, &id).unwrap().html;
        for (prompt, mode, want_change) in [
            ("Slide pertama isinya apa saja?", Mode::Edit, false),
            ("Bagaimana kalau tema warnanya dibuat lebih ceria?", Mode::Edit, false),
            ("Ubah judul slide pertama menjadi 'Halo Dunia'.", Mode::Ask, false),
            ("Ubah judul slide pertama menjadi 'Halo Dunia'.", Mode::Edit, true),
        ] {
            let msgs = build_messages(&[], prompt, &html, mode, None);
            let (text, _) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |_| {})).expect("stream");
            let changed = matches!(decide(mode, &text), Outcome::Apply(_));
            println!("{mode:?} | {prompt} => changed={changed} (want {want_change})");
            assert_eq!(changed, want_change, "reply: {}", &text[..text.len().min(300)]);
        }
    }

    #[test]
    fn system_prompt_includes_rules_and_template() {
        let p = system_prompt("en");
        assert!(p.contains("```file:assets/") && p.contains("window.Deck") && p.contains("Presentation authoring guide"));
        assert!(p.contains("use English (the app interface language)"));
        assert!(system_prompt("id").contains("use Indonesian (the app interface language)"));
        assert!(system_prompt("fr").contains("use English"), "bahasa tak dikenal = Inggris");
    }
}
