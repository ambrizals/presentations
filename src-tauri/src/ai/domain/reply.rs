//! Balasan model: pisahkan penjelasan, blok ```html, ```file: dan ```meta lalu validasi sebelum dipakai.

use super::sse::is_truncated;
use super::modes::{Permissions, ensure_allowed};
use crate::deck::domain::model::AssetFile;
use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Default, PartialEq)]
pub struct Reply {
    pub explanation: String,
    pub html: Option<String>,
    pub files: Vec<AssetFile>,
    /// Isi blok ```meta (objek JSON lengkap pengganti meta.json).
    pub meta: Option<String>,
    /// Ada blok kode yang tidak pernah ditutup (balasan terpotong).
    pub unclosed: bool,
}

enum Block {
    Html,
    Meta,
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
                    } else if info.eq_ignore_ascii_case("meta") && reply.meta.is_none() {
                        Block::Meta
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
                // Model lupa menutup blok html/meta lalu langsung membuka blok `file:`/`meta`: anggap blok itu tertutup di sini,
                // jika tidak isi file ikut tertelan ke index.html.
                let reopened = matches!(kind, Block::Html | Block::Meta)
                    && (trimmed.starts_with("```file:") || (trimmed.eq_ignore_ascii_case("```meta") && !matches!(kind, Block::Meta)));
                if reopened {
                    match kind {
                        Block::Html => reply.html = Some(std::mem::take(body)),
                        _ => reply.meta = Some(std::mem::take(body)),
                    }
                    let info = trimmed.trim_start_matches("```").trim();
                    let next = if info.eq_ignore_ascii_case("meta") && reply.meta.is_none() {
                        Block::Meta
                    } else {
                        Block::File(info.strip_prefix("file:").unwrap_or("").trim().to_string())
                    };
                    open = Some((next, String::new(), line.to_string()));
                } else if trimmed == "```" {
                    match kind {
                        Block::Html => reply.html = Some(std::mem::take(body)),
                        Block::Meta => reply.meta = Some(std::mem::take(body)),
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
            Block::File(_) | Block::Meta => {}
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
    let Some(end) = lower.rfind("</html>") else {
        return Err(AppError::new("ai.html_incomplete"));
    };
    // Apa pun setelah </html> (mis. markup SVG yang tertelan) dirender browser sebagai konten dan menimpa slide.
    if !lower[end + "</html>".len()..].trim().is_empty() {
        return Err(AppError::new("ai.html_trailing"));
    }
    if !(lower.contains("class=\"slide") || lower.contains("class='slide")) {
        return Err(AppError::new("ai.no_slide"));
    }
    Ok(())
}

/// Path `assets/...` yang dirujuk HTML (atribut `src`/`href`, `url(...)` di CSS), tanpa duplikat.
/// Hanya rujukan yang diawali tanda kutip atau kurung; rujukan yang disusun skrip (`+`, `$`, `{`) dilewati.
pub fn asset_refs(html: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let bytes = html.as_bytes();
    let mut from = 0;
    while let Some(i) = html[from..].find("assets/") {
        let at = from + i;
        from = at + "assets/".len();
        if at == 0 || !matches!(bytes[at - 1], b'"' | b'\'' | b'(') {
            continue;
        }
        let end = html[at..].find(|c: char| matches!(c, '"' | '\'' | ')' | '?' | '#') || c.is_whitespace()).map_or(html.len(), |e| at + e);
        let path = &html[at..end];
        if path.len() > "assets/".len() && !path.contains(['+', '$', '{']) && !out.iter().any(|p| p == path) {
            out.push(path.to_string());
        }
    }
    out
}

/// Batas ukuran meta.json hasil AI.
pub const MAX_META_BYTES: usize = 20_000;

/// Pastikan blok meta adalah objek JSON yang wajar; kembalikan bentuk yang sudah dirapikan.
pub fn validate_meta(text: &str) -> AppResult<String> {
    if text.len() > MAX_META_BYTES {
        return Err(AppError::new("ai.meta_invalid"));
    }
    match serde_json::from_str::<serde_json::Value>(text) {
        Ok(v) if v.is_object() => serde_json::to_string_pretty(&v).map_err(|_| AppError::new("ai.meta_invalid")),
        _ => Err(AppError::new("ai.meta_invalid")),
    }
}

/// Validasi menyeluruh sebelum ada yang ditulis: terpotong, izin mode, html, dan meta.
/// Mengembalikan meta yang sudah dirapikan (bila ada).
pub fn validate_reply(reply: &Reply, stop: Option<&str>, perms: &Permissions) -> AppResult<Option<String>> {
    if reply.unclosed || is_truncated(stop) {
        return Err(AppError::new("ai.truncated"));
    }
    ensure_allowed(reply, perms)?;
    let has_other = !reply.files.is_empty() || reply.meta.is_some();
    // html wajib kecuali balasan memang hanya berisi aset/meta.
    if reply.html.is_some() || !has_other {
        validate_html(reply, stop)?;
    }
    reply.meta.as_deref().map(validate_meta).transpose()
}
