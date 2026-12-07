//! Tauri commands of the deck context: create, read/write, drafts, history, assets.

use crate::deck::application::assets::{import_asset, write_assets};
use crate::deck::application::create::create;
use crate::deck::application::files::{draft_set, read, restore, update_meta, write};
use crate::deck::application::history::history;
use crate::deck::domain::model::{AssetFile, DeckData, Snapshot};
use crate::library::application::open_deck::{open_deck_at, OpenedDeck};
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use std::path::Path;
use tauri::{AppHandle, State};

/// Buat deck baru di folder `parent` (dipilih pengguna) dan langsung buka.
#[tauri::command]
pub fn deck_create(app: AppHandle, decks: State<Decks>, parent: String, title: String, lang: Option<String>) -> AppResult<OpenedDeck> {
    let dir = create(Path::new(&parent), &title, lang.as_deref().unwrap_or("en"))?;
    open_deck_at(&app, &decks, &dir)
}

#[tauri::command]
pub fn deck_read(decks: State<Decks>, id: String) -> AppResult<DeckData> {
    read(&decks, &id)
}

#[tauri::command]
pub fn deck_write(decks: State<Decks>, id: String, html: String, source: String) -> AppResult<()> {
    write(&decks, &id, &html, &source)
}

/// Draft `index.html` di memori untuk deck dengan auto save mati (tidak menulis disk).
#[tauri::command]
pub fn deck_draft_set(decks: State<Decks>, id: String, html: String) -> AppResult<()> {
    draft_set(&decks, &id, &html)
}

#[tauri::command]
pub fn deck_draft_clear(decks: State<Decks>, id: String) {
    decks.clear_draft(&id);
}

#[tauri::command]
pub fn deck_write_assets(decks: State<Decks>, id: String, files: Vec<AssetFile>) -> AppResult<Vec<String>> {
    write_assets(&decks, &id, &files)
}

#[tauri::command]
pub fn deck_history(decks: State<Decks>, id: String) -> AppResult<Vec<Snapshot>> {
    history(&decks, &id)
}

#[tauri::command]
pub fn deck_restore(decks: State<Decks>, id: String, name: String) -> AppResult<String> {
    restore(&decks, &id, &name)
}

#[tauri::command]
pub fn deck_update_meta(decks: State<Decks>, id: String, meta: String) -> AppResult<()> {
    update_meta(&decks, &id, &meta)
}

#[tauri::command]
pub fn deck_import_asset(decks: State<Decks>, id: String, path: String) -> AppResult<String> {
    import_asset(&decks, &id, Path::new(&path))
}
