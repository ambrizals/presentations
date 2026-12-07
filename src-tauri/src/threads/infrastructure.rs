//! Where conversations live inside a deck folder (`.studio/chat.json`, `.studio/threads/`).

use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};
use std::fs;
use std::path::{Path, PathBuf};

pub(crate) const CHAT_FILE: &str = ".studio/chat.json";
const THREADS_DIR: &str = ".studio/threads";

/// Folder thread di dalam deck. Menolak jika `.studio/threads` ternyata symlink keluar deck.
pub(crate) fn threads_dir(decks: &Decks, id: &str, create: bool) -> AppResult<PathBuf> {
    let dir = deck_dir(decks, id)?;
    let td = dir.join(THREADS_DIR);
    if create {
        fs::create_dir_all(&td).map_err(AppError::io)?;
    }
    match td.canonicalize() {
        Ok(real) if real.starts_with(&dir) => Ok(real),
        Ok(_) => Err(AppError::new("thread.folder_invalid")),
        Err(_) => Ok(td), // belum ada: pembacaan akan mengembalikan kosong
    }
}

pub(crate) fn read_opt(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}
