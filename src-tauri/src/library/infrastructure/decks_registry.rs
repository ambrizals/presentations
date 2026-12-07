//! Registry `id -> folder` plus in-memory drafts (shared state managed by Tauri).
//! The folder paths are validated here; everything else reaches a deck through `Decks::get`.

use crate::library::domain::recent::{deck_id_for, RecentEntry};
use crate::shared::error::{AppError, AppResult};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Registry `id -> folder` untuk deck yang sedang dikenal (riwayat + yang baru dibuka),
/// plus draft `index.html` di memori untuk deck dengan auto save mati. Draft tidak pernah
/// ditulis ke disk dan hanya disajikan ke iframe Studio (`slide://…?draft=1`).
#[derive(Default)]
pub struct Decks {
    paths: Mutex<HashMap<String, PathBuf>>,
    drafts: Mutex<HashMap<String, String>>,
}

impl Decks {
    pub fn get(&self, id: &str) -> Option<PathBuf> {
        self.paths.lock().unwrap().get(id).cloned()
    }

    /// Daftarkan entri dari riwayat tanpa memeriksa disk (folder bisa saja sedang tidak tersambung).
    pub fn insert_known(&self, entries: &[RecentEntry]) {
        let mut map = self.paths.lock().unwrap();
        for e in entries {
            map.insert(e.id.clone(), PathBuf::from(&e.path));
        }
    }

    /// Validasi folder pilihan pengguna (harus berisi `index.html`) lalu daftarkan.
    /// Mengembalikan `(id, path kanonik)`.
    pub fn register(&self, path: &Path) -> AppResult<(String, PathBuf)> {
        let real = path.canonicalize().map_err(|_| AppError::new("deck.not_found").with("path", path.display()))?;
        if !real.is_dir() {
            return Err(AppError::new("deck.not_found").with("path", path.display()));
        }
        if !real.join("index.html").is_file() {
            return Err(AppError::new("deck.not_a_deck").with("path", real.display()));
        }
        let id = deck_id_for(&real);
        self.paths.lock().unwrap().insert(id.clone(), real.clone());
        Ok((id, real))
    }

    pub fn forget(&self, id: &str) {
        self.paths.lock().unwrap().remove(id);
        self.clear_draft(id);
    }

    pub fn set_draft(&self, id: &str, html: String) {
        self.drafts.lock().unwrap().insert(id.to_string(), html);
    }

    pub fn draft(&self, id: &str) -> Option<String> {
        self.drafts.lock().unwrap().get(id).cloned()
    }

    pub fn clear_draft(&self, id: &str) {
        self.drafts.lock().unwrap().remove(id);
    }
}
