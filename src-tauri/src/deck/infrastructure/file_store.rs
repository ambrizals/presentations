//! Deck folders on disk: id -> directory (path safety), unique folder names, history snapshots.

use crate::deck::domain::model::Snapshot;
use crate::deck::domain::rules::{parse_snapshot, slugify, HISTORY_DIR, HISTORY_KEEP, MANUAL_SNAPSHOT_GAP_MS};
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::clock::now_ms_wide as now_ms;
use crate::shared::error::{AppError, AppResult};
use crate::shared::fs::atomic_write;
use std::fs;
use std::path::{Path, PathBuf};

/// Folder deck untuk `id`: harus terdaftar di `Decks`, masih ada, dan masih berisi `index.html`.
/// Path dikanonikalkan di sini; `id` dari webview tidak pernah menjadi bagian path.
pub fn deck_dir(decks: &Decks, id: &str) -> AppResult<PathBuf> {
    let registered = decks.get(id).ok_or_else(|| AppError::new("deck.not_found"))?;
    let dir = registered
        .canonicalize()
        .map_err(|_| AppError::new("deck.not_found").with("path", registered.display()))?;
    if !dir.is_dir() || !dir.join("index.html").is_file() {
        return Err(AppError::new("deck.not_found").with("path", dir.display()));
    }
    Ok(dir)
}


pub(crate) fn unique_id(root: &Path, title: &str) -> String {
    let base = slugify(title);
    if !root.join(&base).exists() {
        return base;
    }
    (2..)
        .map(|n| format!("{base}-{n}"))
        .find(|c| !root.join(c).exists())
        .unwrap()
}


pub(crate) fn snapshot(dir: &Path, source: &str, current: &str) -> AppResult<()> {
    let hist = dir.join(HISTORY_DIR);
    fs::create_dir_all(&hist).map_err(AppError::io)?;
    let now = now_ms();
    if source == "manual" {
        let newest = history_in(&hist).into_iter().next();
        if newest.is_some_and(|s| now.saturating_sub(s.ts as u128) < MANUAL_SNAPSHOT_GAP_MS) {
            return Ok(());
        }
    }
    atomic_write(&hist.join(format!("{now}-{source}.html")), current.as_bytes())?;
    let all = history_in(&hist);
    for old in all.into_iter().skip(HISTORY_KEEP) {
        let _ = fs::remove_file(hist.join(old.name));
    }
    Ok(())
}

pub(crate) fn history_in(hist: &Path) -> Vec<Snapshot> {
    let mut list: Vec<Snapshot> = fs::read_dir(hist)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| parse_snapshot(&e.file_name().to_string_lossy()))
                .collect()
        })
        .unwrap_or_default();
    list.sort_by(|a, b| b.ts.cmp(&a.ts).then_with(|| b.name.cmp(&a.name)));
    list
}
