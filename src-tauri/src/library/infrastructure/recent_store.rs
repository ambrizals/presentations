//! The history list in the Tauri settings store (`settings.json`, key `recent_decks`).

use crate::library::domain::recent::RecentEntry;
use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STORE_FILE;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

/// Model lama (satu folder library). Hanya dibaca sekali untuk migrasi ke riwayat, lalu dihapus.
pub const KEY_LEGACY_LIBRARY: &str = "library_path";
const KEY_RECENT: &str = "recent_decks";

pub fn load_recent(app: &AppHandle) -> Vec<RecentEntry> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY_RECENT))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

pub fn save_recent(app: &AppHandle, list: &[RecentEntry]) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_RECENT, serde_json::to_value(list).map_err(AppError::io)?);
    store.save().map_err(AppError::io)
}
