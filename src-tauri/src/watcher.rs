//! Mengawasi folder presentasi yang sedang dibuka di Studio dan memberi tahu frontend
//! (event `deck-changed`) saat file berubah di luar aplikasi.

use crate::error::{AppError, AppResult};
use notify::RecursiveMode;
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Default)]
pub struct WatcherState(Mutex<Option<Debouncer<notify::RecommendedWatcher>>>);

#[derive(Clone, Serialize)]
struct Changed {
    id: String,
}

/// File yang tidak relevan untuk preview: riwayat/chat Studio dan file sementara tulis-atomik.
pub fn is_relevant(deck_dir: &Path, path: &Path) -> bool {
    let rel = path.strip_prefix(deck_dir).unwrap_or(path);
    if rel.components().any(|c| c.as_os_str() == ".studio") {
        return false;
    }
    if path.extension().is_some_and(|e| e == "tmp-write") {
        return false;
    }
    true
}

impl WatcherState {
    pub fn watch(&self, app: AppHandle, id: String, dir: std::path::PathBuf) -> AppResult<()> {
        let emit_dir = dir.clone();
        let emit_id = id.clone();
        let mut debouncer = new_debouncer(Duration::from_millis(300), move |res: DebounceEventResult| {
            if let Ok(events) = res {
                if events.iter().any(|e| is_relevant(&emit_dir, &e.path)) {
                    let _ = app.emit("deck-changed", Changed { id: emit_id.clone() });
                }
            }
        })
        .map_err(AppError::io)?;
        debouncer
            .watcher()
            .watch(&dir, RecursiveMode::Recursive)
            .map_err(AppError::io)?;
        *self.0.lock().unwrap() = Some(debouncer); // yang lama otomatis berhenti (drop)
        Ok(())
    }

    pub fn stop(&self) {
        *self.0.lock().unwrap() = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_studio_and_temp_files() {
        let d = Path::new("/lib/deck");
        assert!(is_relevant(d, Path::new("/lib/deck/index.html")));
        assert!(is_relevant(d, Path::new("/lib/deck/assets/a.svg")));
        assert!(!is_relevant(d, Path::new("/lib/deck/.studio/history/1-ai.html")));
        assert!(!is_relevant(d, Path::new("/lib/deck/.studio/chat.json")));
        assert!(!is_relevant(d, Path::new("/lib/deck/index.tmp-write")));
    }
}
