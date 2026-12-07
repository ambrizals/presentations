//! Mode AI buatan user di store aplikasi (key terpisah dari `ai` agar pengaturan lama tidak terdampak).

use crate::ai::domain::modes::{AiMode, normalize_custom};
use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STORE_FILE;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const KEY_MODES: &str = "ai_modes";

/// Daftar mode custom; data rusak atau tidak ada = daftar kosong.
pub fn load(app: &AppHandle) -> Vec<AiMode> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY_MODES))
        .and_then(|v| serde_json::from_value::<Vec<AiMode>>(v).ok())
        .and_then(|l| normalize_custom(l).ok())
        .unwrap_or_default()
}

pub fn save(app: &AppHandle, modes: &[AiMode]) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_MODES, serde_json::to_value(modes).map_err(AppError::io)?);
    store.save().map_err(AppError::io)
}
