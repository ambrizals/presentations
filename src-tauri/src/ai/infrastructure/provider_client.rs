//! HTTP ke penyedia (Anthropic dan OpenAI-compatible): stream, non-stream, uji koneksi, daftar model.

use super::keychain::get_key;
use crate::ai::domain::completion::{friendly_error, is_chat_model, parse_completion};
use crate::ai::domain::prompt::ChatMsg;
use crate::ai::domain::provider::{AiSettings, Connection, Kind, preset};
use crate::ai::domain::sse::{Item, SseEvent, SseParser, extract};
use crate::shared::error::{AppError, AppResult};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::time::Duration;

const ANTHROPIC_VERSION: &str = "2023-06-01";
const STREAM_IDLE: Duration = Duration::from_secs(120);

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
