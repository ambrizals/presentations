//! Tauri commands of the library context (history and opening decks).

use crate::library::application::open_deck::{open_deck_at, OpenedDeck};
use crate::library::application::recent::{list_recent, remove_recent};
use crate::library::domain::recent::RecentItem;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use std::path::Path;
use tauri::{AppHandle, State};

/// Buka folder yang berisi `index.html` dari lokasi mana pun.
#[tauri::command]
pub fn deck_open(app: AppHandle, decks: State<Decks>, path: String) -> AppResult<OpenedDeck> {
    open_deck_at(&app, &decks, Path::new(&path))
}

/// Riwayat deck (terbaru dulu) dengan metadata terkini; folder yang sudah hilang bertanda `missing`.
#[tauri::command]
pub fn recent_list(app: AppHandle) -> Vec<RecentItem> {
    list_recent(&app)
}

/// Hapus dari riwayat (folder di disk tidak disentuh) beserta state viewer-nya.
#[tauri::command]
pub fn recent_remove(app: AppHandle, decks: State<Decks>, id: String) -> AppResult<()> {
    remove_recent(&app, &decks, &id)
}
