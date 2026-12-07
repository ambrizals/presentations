//! Pengaturan AI (provider, base URL, model) di store aplikasi. Key tidak ada di sini.

use crate::ai::domain::provider::AiSettings;
use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STORE_FILE;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const KEY_AI: &str = "ai";

pub fn load(app: &AppHandle) -> AiSettings {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY_AI))
        .and_then(|v| serde_json::from_value::<AiSettings>(v).ok())
        .and_then(|s| s.normalized().ok())
        .unwrap_or_default()
}

pub fn save(app: &AppHandle, settings: &AiSettings) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_AI, serde_json::to_value(settings).map_err(AppError::io)?);
    store.save().map_err(AppError::io)
}
