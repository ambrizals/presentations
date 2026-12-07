//! Membaca respons penyedia: jawaban non-stream, galat HTTP -> kode, dan penyaring daftar model.

use super::provider::Kind;
use super::sse::error_text;
use crate::shared::error::{AppError, AppResult};
use serde_json::Value;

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
