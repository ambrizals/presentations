//! Tauri commands of the settings context (UI language).

use crate::settings::domain::valid_language;
use crate::settings::infrastructure::{load_language, save_language};
use crate::shared::error::{AppError, AppResult};
use tauri::AppHandle;

/// Bahasa UI tersimpan (`None` bila belum pernah dipilih; frontend lalu mendeteksi bahasa sistem).
#[tauri::command]
pub fn app_get_language(app: AppHandle) -> Option<String> {
    load_language(&app)
}

#[tauri::command]
pub fn app_set_language(app: AppHandle, language: String) -> AppResult<()> {
    if !valid_language(&language) {
        return Err(AppError::new("app.unsupported_language").with("language", &language));
    }
    save_language(&app, language)
}
