//! The viewer state in the Tauri state store (`state.json`), keyed by deck id.

use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STATE_FILE;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

pub fn load(app: &AppHandle, id: &str) -> AppResult<serde_json::Value> {
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    Ok(store.get(id).unwrap_or_else(|| serde_json::json!({})))
}

pub fn save(app: &AppHandle, id: &str, value: serde_json::Value) -> AppResult<()> {
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    store.set(id.to_string(), value);
    store.save().map_err(AppError::io)
}

pub fn delete(app: &AppHandle, id: &str) -> AppResult<()> {
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    store.delete(id);
    store.save().map_err(AppError::io)
}

/// Best effort: drop a deck's state when the deck leaves the history.
pub fn forget(app: &AppHandle, id: &str) {
    if let Ok(store) = app.store(STATE_FILE) {
        store.delete(id);
        let _ = store.save();
    }
}

/// Move state from old ids to new ids (legacy library migration); never overwrites an existing new entry.
pub fn rekey(app: &AppHandle, moved: Vec<(String, String)>) {
    if let Ok(state) = app.store(STATE_FILE) {
        for (old, new) in moved {
            if let Some(v) = state.get(&old) {
                if state.get(&new).is_none() {
                    state.set(new, v);
                }
                state.delete(&old);
            }
        }
        let _ = state.save();
    }
}
