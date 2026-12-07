//! Parser SSE inkremental dan ekstraksi potongan teks per jenis API.

use super::provider::Kind;
use serde_json::Value;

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

pub(crate) fn error_text(v: &Value) -> String {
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
