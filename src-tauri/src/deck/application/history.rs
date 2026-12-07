//! Use case: list a deck's snapshots (newest first).

use crate::deck::domain::model::Snapshot;
use crate::deck::domain::rules::{parse_snapshot, HISTORY_DIR};
use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use std::fs;

/// Riwayat terbaru lebih dulu.
pub fn history(decks: &Decks, id: &str) -> AppResult<Vec<Snapshot>> {
    let dir = deck_dir(decks, id)?.join(HISTORY_DIR);
    let mut list: Vec<Snapshot> = match fs::read_dir(&dir) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .filter_map(|e| parse_snapshot(&e.file_name().to_string_lossy()))
            .collect(),
        Err(_) => Vec::new(),
    };
    list.sort_by(|a, b| b.ts.cmp(&a.ts).then_with(|| b.name.cmp(&a.name)));
    Ok(list)
}
