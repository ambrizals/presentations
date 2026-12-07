//! Tauri commands of the threads context (conversation storage per deck).

use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use crate::threads::application as app;
use tauri::State;

#[tauri::command]
pub fn chat_load(decks: State<Decks>, id: String) -> AppResult<Option<String>> {
    app::chat_load(&decks, &id)
}

#[tauri::command]
pub fn chat_retire_legacy(decks: State<Decks>, id: String) -> AppResult<()> {
    app::chat_retire_legacy(&decks, &id)
}

#[tauri::command]
pub fn thread_index_load(decks: State<Decks>, id: String) -> AppResult<Option<String>> {
    app::thread_index_load(&decks, &id)
}

#[tauri::command]
pub fn thread_index_save(decks: State<Decks>, id: String, json: String) -> AppResult<()> {
    app::thread_index_save(&decks, &id, &json)
}

#[tauri::command]
pub fn thread_load(decks: State<Decks>, id: String, tid: String) -> AppResult<Option<String>> {
    app::thread_load(&decks, &id, &tid)
}

#[tauri::command]
pub fn thread_save(decks: State<Decks>, id: String, tid: String, json: String) -> AppResult<()> {
    app::thread_save(&decks, &id, &tid, &json)
}

#[tauri::command]
pub fn thread_delete(decks: State<Decks>, id: String, tid: String) -> AppResult<()> {
    app::thread_delete(&decks, &id, &tid)
}
