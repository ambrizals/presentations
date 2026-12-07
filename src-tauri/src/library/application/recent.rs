//! Use cases for the history list: describe entries for the UI, list, remove.

use crate::library::domain::recent::{remove, RecentEntry, RecentItem};
use crate::library::infrastructure::decks_registry::Decks;
use crate::library::infrastructure::presentation_reader::read_presentation;
use crate::library::infrastructure::recent_store::{load_recent, save_recent};
use crate::shared::error::{AppError, AppResult};
use std::path::Path;
use tauri::AppHandle;

/// Metadata untuk UI. Folder yang hilang tetap ditampilkan dengan nama foldernya.
pub fn describe(entry: &RecentEntry) -> RecentItem {
    let path = Path::new(&entry.path);
    match read_presentation(path) {
        Some(p) => RecentItem {
            id: entry.id.clone(),
            path: entry.path.clone(),
            title: p.title,
            description: p.description,
            author: p.author,
            date: p.date,
            thumbnail: p.thumbnail,
            missing: false,
            last_opened_ms: entry.last_opened_ms,
        },
        None => RecentItem {
            id: entry.id.clone(),
            path: entry.path.clone(),
            title: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| entry.path.clone()),
            description: None,
            author: None,
            date: None,
            thumbnail: None,
            missing: true,
            last_opened_ms: entry.last_opened_ms,
        },
    }
}

/// Riwayat deck (terbaru dulu) dengan metadata terkini; folder yang sudah hilang bertanda `missing`.
pub fn list_recent(app: &AppHandle) -> Vec<RecentItem> {
    load_recent(app).iter().map(describe).collect()
}

/// Hapus dari riwayat (folder di disk tidak disentuh) beserta state viewer-nya.
pub fn remove_recent(app: &AppHandle, decks: &Decks, id: &str) -> AppResult<()> {
    let mut list = load_recent(app);
    if !remove(&mut list, id) {
        return Err(AppError::new("recent.not_found"));
    }
    save_recent(app, &list)?;
    decks.forget(id);
    crate::viewer_state::store::forget(app, id);
    Ok(())
}
