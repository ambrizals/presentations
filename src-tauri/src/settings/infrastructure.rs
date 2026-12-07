//! The saved UI language in the settings store.

use crate::settings::domain::valid_language;
use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STORE_FILE;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const KEY_LANGUAGE: &str = "language";

/// Bahasa UI tersimpan (`None` bila belum pernah dipilih; frontend lalu mendeteksi bahasa sistem).
pub fn load_language(app: &AppHandle) -> Option<String> {
    let store = app.store(STORE_FILE).ok()?;
    store.get(KEY_LANGUAGE).and_then(|v| v.as_str().map(String::from)).filter(|c| valid_language(c))
}

pub fn save_language(app: &AppHandle, language: String) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_LANGUAGE, language);
    store.save().map_err(AppError::io)
}
