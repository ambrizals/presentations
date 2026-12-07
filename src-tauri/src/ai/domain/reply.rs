//! Balasan model: pisahkan penjelasan, blok ```html dan ```file: lalu validasi sebelum dipakai.

use super::sse::is_truncated;
use crate::deck::domain::model::AssetFile;
use crate::shared::error::{AppError, AppResult};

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
