//! Tauri commands of the watcher context.

use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use crate::watcher::infrastructure::WatcherState;
use tauri::{AppHandle, State};

#[tauri::command]
pub fn watch_deck(app: AppHandle, decks: State<Decks>, watcher: State<WatcherState>, id: String) -> AppResult<()> {
    let dir = deck_dir(&decks, &id)?;
    watcher.watch(app, id, dir)
}

#[tauri::command]
pub fn unwatch_deck(watcher: State<WatcherState>) {
    watcher.stop();
}
