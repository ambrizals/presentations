//! Use case: baca dan simpan pengaturan AI.

use crate::ai::domain::provider::AiSettings;
use crate::ai::infrastructure::{keychain, settings_store};
use crate::shared::error::AppResult;
use tauri::AppHandle;

/// Pengaturan + apakah key tersimpan; key itu sendiri tidak pernah keluar dari Rust.
#[derive(serde::Serialize)]
pub struct AiSettingsView {
    #[serde(flatten)]
    pub settings: AiSettings,
    pub has_key: bool,
}

pub fn get_view(app: &AppHandle) -> AiSettingsView {
    let settings = settings_store::load(app);
    let has_key = keychain::get_key(&settings.provider).is_some();
    AiSettingsView { settings, has_key }
}

pub fn save(app: &AppHandle, settings: AiSettings) -> AppResult<AiSettings> {
    let settings = settings.normalized()?;
    settings_store::save(app, &settings)?;
    Ok(settings)
}
