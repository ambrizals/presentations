//! Use cases for conversation storage: legacy chat migration and thread CRUD.

use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};
use crate::shared::fs::atomic_write;
use crate::threads::domain::{require_object, valid_thread_id};
use crate::threads::infrastructure::{read_opt, threads_dir, CHAT_FILE};
use std::fs;

/// Chat lama (satu berkas per deck). Hanya dibaca untuk migrasi ke thread; `None` bila tidak ada/kosong.
pub fn chat_load(decks: &Decks, id: &str) -> AppResult<Option<String>> {
    let dir = deck_dir(decks, id)?;
    let text = fs::read_to_string(dir.join(CHAT_FILE)).ok();
    Ok(text.filter(|t| t.trim().len() > 2))
}

/// Pensiunkan chat lama setelah berhasil dimigrasikan (diganti nama, tidak dihapus).
pub fn chat_retire_legacy(decks: &Decks, id: &str) -> AppResult<()> {
    let dir = deck_dir(decks, id)?;
    let from = dir.join(CHAT_FILE);
    if from.is_file() {
        fs::rename(&from, dir.join(".studio/chat.json.migrated")).map_err(AppError::io)?;
    }
    Ok(())
}

pub fn thread_index_load(decks: &Decks, id: &str) -> AppResult<Option<String>> {
    Ok(read_opt(&threads_dir(decks, id, false)?.join("index.json")))
}

pub fn thread_index_save(decks: &Decks, id: &str, json: &str) -> AppResult<()> {
    require_object(json, true)?;
    atomic_write(&threads_dir(decks, id, true)?.join("index.json"), json.as_bytes())
}

pub fn thread_load(decks: &Decks, id: &str, tid: &str) -> AppResult<Option<String>> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    Ok(read_opt(&threads_dir(decks, id, false)?.join(format!("{tid}.json"))))
}

pub fn thread_save(decks: &Decks, id: &str, tid: &str, json: &str) -> AppResult<()> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    require_object(json, false)?;
    atomic_write(&threads_dir(decks, id, true)?.join(format!("{tid}.json")), json.as_bytes())
}

pub fn thread_delete(decks: &Decks, id: &str, tid: &str) -> AppResult<()> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    let file = threads_dir(decks, id, false)?.join(format!("{tid}.json"));
    match fs::remove_file(file) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(AppError::new("io.delete_failed").with("detail", e)),
    }
}
