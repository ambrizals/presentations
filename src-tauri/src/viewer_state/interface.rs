//! Tauri commands of the viewer-state context.

use crate::shared::error::{AppError, AppResult};
use crate::viewer_state::{domain, store};
use tauri::AppHandle;

#[tauri::command]
pub fn state_load(app: AppHandle, id: String) -> AppResult<serde_json::Value> {
    store::load(&app, &id)
}

#[tauri::command]
pub fn state_set(app: AppHandle, id: String, key: String, value: serde_json::Value) -> AppResult<()> {
    if id.is_empty() || id.len() > 255 {
        return Err(AppError::new("deck.invalid_id"));
    }
    let current = store::load(&app, &id)?;
    store::save(&app, &id, domain::set_key(current, &key, value)?)
}

#[tauri::command]
pub fn state_reset(app: AppHandle, id: String) -> AppResult<()> {
    store::delete(&app, &id)
}
