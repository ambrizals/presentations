//! Use case: one-time migration of the old single-folder library into the history.

use crate::library::domain::recent::{deck_id_for, touch, RecentEntry};
use crate::library::infrastructure::presentation_reader::scan;
use crate::library::infrastructure::recent_store::{load_recent, save_recent, KEY_LEGACY_LIBRARY};
use crate::shared::clock::now_ms;
use crate::shared::error::{AppError, AppResult};
use crate::shared::store::STORE_FILE;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

/// Migrasi satu kali dari model lama (satu folder library berisi banyak deck): setiap deck
/// di dalamnya masuk riwayat. Mengembalikan pasangan `(id lama = nama folder, id baru)` agar
/// state viewer ikut dipindahkan.
pub fn migrate_library(root: &Path, list: &mut Vec<RecentEntry>, now_ms: u64) -> Vec<(String, String)> {
    let Ok(found) = scan(root) else { return Vec::new() };
    let mut moved = Vec::new();
    for (i, p) in found.into_iter().enumerate() {
        let Ok(real) = root.join(&p.id).canonicalize() else { continue };
        let id = deck_id_for(&real);
        if list.iter().any(|e| e.id == id) {
            continue; // sudah ada di riwayat: jangan menimpa waktu bukanya
        }
        // Waktu dikurangi indeks supaya urutan judul dari scan tetap terjaga.
        let entry = RecentEntry { id: id.clone(), path: real.to_string_lossy().into_owned(), last_opened_ms: now_ms.saturating_sub(i as u64) };
        touch(list, entry);
        moved.push((p.id, id));
    }
    list.sort_by(|a, b| b.last_opened_ms.cmp(&a.last_opened_ms));
    moved
}

/// Pindahkan library lama ke riwayat sekali saja (dan state viewer-nya ke id baru).
pub fn migrate_legacy_library(app: &AppHandle) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    let Some(root) = store.get(KEY_LEGACY_LIBRARY).and_then(|v| v.as_str().map(PathBuf::from)) else {
        return Ok(());
    };
    let mut list = load_recent(app);
    let moved = migrate_library(&root, &mut list, now_ms());
    save_recent(app, &list)?;
    crate::viewer_state::store::rekey(app, moved);
    store.delete(KEY_LEGACY_LIBRARY);
    store.save().map_err(AppError::io)
}
