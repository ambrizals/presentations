//! Use cases on a deck's files: read, write (with snapshot), drafts, restore, meta.

use crate::deck::domain::model::DeckData;
use crate::deck::domain::rules::{clean_source, parse_snapshot, HISTORY_DIR, MAX_HTML_BYTES};
use crate::deck::infrastructure::file_store::{deck_dir, snapshot};
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};
use crate::shared::fs::atomic_write;
use std::fs;

pub fn read(decks: &Decks, id: &str) -> AppResult<DeckData> {
    let dir = deck_dir(decks, id)?;
    let html = fs::read_to_string(dir.join("index.html")).map_err(|_| AppError::new("deck.index_missing"))?;
    let meta = fs::read_to_string(dir.join("meta.json")).unwrap_or_else(|_| "{}".into());
    Ok(DeckData { html, meta })
}

/// Tulis `index.html`. Isi sebelumnya disnapshot (kecuali tidak berubah).
pub fn write(decks: &Decks, id: &str, html: &str, source: &str) -> AppResult<()> {
    let source = clean_source(source)?;
    if html.len() > MAX_HTML_BYTES {
        return Err(AppError::new("deck.too_large"));
    }
    let dir = deck_dir(decks, id)?;
    let index = dir.join("index.html");
    // Isi yang sama dengan disk tetap berarti "sudah tersimpan": draft (jika ada) tidak lagi diperlukan.
    if let Ok(current) = fs::read_to_string(&index) {
        if current == html {
            decks.clear_draft(id);
            return Ok(());
        }
        snapshot(&dir, source, &current)?;
    }
    atomic_write(&index, html.as_bytes())?;
    decks.clear_draft(id);
    Ok(())
}

/// Simpan draft `index.html` di memori (auto save mati). Tidak menyentuh disk; hanya untuk deck terdaftar.
pub fn draft_set(decks: &Decks, id: &str, html: &str) -> AppResult<()> {
    if html.len() > MAX_HTML_BYTES {
        return Err(AppError::new("deck.too_large"));
    }
    deck_dir(decks, id)?;
    decks.set_draft(id, html.to_string());
    Ok(())
}

pub fn restore(decks: &Decks, id: &str, name: &str) -> AppResult<String> {
    if parse_snapshot(name).is_none() || name.contains(['/', '\\']) {
        return Err(AppError::new("deck.snapshot_invalid"));
    }
    let dir = deck_dir(decks, id)?;
    let html = fs::read_to_string(dir.join(HISTORY_DIR).join(name)).map_err(|_| AppError::new("deck.snapshot_missing"))?;
    write(decks, id, &html, "restore")?;
    Ok(html)
}

pub fn update_meta(decks: &Decks, id: &str, meta: &str) -> AppResult<()> {
    serde_json::from_str::<serde_json::Value>(meta).map_err(|e| AppError::new("deck.meta_invalid").with("detail", e))?;
    let dir = deck_dir(decks, id)?;
    atomic_write(&dir.join("meta.json"), meta.as_bytes())
}
