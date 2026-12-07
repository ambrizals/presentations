//! Use case: daftar mode AI (bawaan + custom) dan penyimpanan mode custom.

use crate::ai::domain::modes::{AiMode, all_modes, normalize_custom};
use crate::ai::infrastructure::modes_store;
use crate::shared::error::AppResult;
use tauri::AppHandle;

pub fn list(app: &AppHandle) -> Vec<AiMode> {
    all_modes(&modes_store::load(app))
}

/// Simpan mode custom (bawaan diabaikan oleh validasi: id `ask`/`edit` ditolak) dan kembalikan daftar lengkap.
pub fn save_custom(app: &AppHandle, custom: Vec<AiMode>) -> AppResult<Vec<AiMode>> {
    let custom = normalize_custom(custom)?;
    modes_store::save(app, &custom)?;
    Ok(all_modes(&custom))
}
