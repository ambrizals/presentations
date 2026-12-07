//! Use case: create a new deck from the localized starter template.

use crate::deck::domain::template::{localize_html, localize_meta, replace_title, TEMPLATE_HTML};
use crate::deck::infrastructure::file_store::unique_id;
use crate::shared::error::{AppError, AppResult};
use crate::shared::fs::atomic_write;
use std::fs;
use std::path::{Path, PathBuf};

/// Buat deck baru di dalam folder `parent` (dipilih pengguna). Mengembalikan folder deck baru.
pub fn create(parent: &Path, title: &str, lang: &str) -> AppResult<PathBuf> {
    let title = title.trim();
    if title.is_empty() || title.len() > 200 {
        return Err(AppError::new("deck.title_empty"));
    }
    if !parent.is_dir() {
        return Err(AppError::new("deck.parent_missing").with("path", parent.display()));
    }
    let dir = parent.join(unique_id(parent, title));
    fs::create_dir_all(dir.join("assets")).map_err(AppError::io)?;
    let escaped = title.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let html = replace_title(&localize_html(TEMPLATE_HTML, lang), &escaped);
    atomic_write(&dir.join("index.html"), html.as_bytes())?;
    let mut meta = localize_meta(lang);
    meta["title"] = serde_json::Value::String(title.to_string());
    atomic_write(&dir.join("meta.json"), serde_json::to_string_pretty(&meta).unwrap().as_bytes())?;
    Ok(dir)
}
