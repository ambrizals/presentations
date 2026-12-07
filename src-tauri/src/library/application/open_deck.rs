//! Use case: open (or create-then-open) a deck and put it on top of the history.

use crate::library::domain::recent::{touch, RecentEntry};
use crate::library::infrastructure::decks_registry::Decks;
use crate::library::infrastructure::presentation_reader::read_presentation;
use crate::library::infrastructure::recent_store::{load_recent, save_recent};
use crate::shared::clock::now_ms;
use crate::shared::error::AppResult;
use std::path::Path;
use tauri::AppHandle;

/// Deck yang baru dibuka/dibuat: `id` untuk route dan `title` untuk tampilan.
#[derive(serde::Serialize)]
pub struct OpenedDeck {
    pub id: String,
    pub title: String,
}

/// Daftarkan folder, catat di riwayat (paling atas), dan kembalikan id-nya.
pub fn open_deck_at(app: &AppHandle, decks: &Decks, path: &Path) -> AppResult<OpenedDeck> {
    let (id, real) = decks.register(path)?;
    let mut list = load_recent(app);
    touch(&mut list, RecentEntry { id: id.clone(), path: real.to_string_lossy().into_owned(), last_opened_ms: now_ms() });
    save_recent(app, &list)?;
    let title = read_presentation(&real).map(|p| p.title).unwrap_or_else(|| id.clone());
    Ok(OpenedDeck { id, title })
}
