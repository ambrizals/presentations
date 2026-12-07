//! The `notify` debouncer that emits `deck-changed` to the frontend.

use crate::shared::error::{AppError, AppResult};
use crate::watcher::domain::is_relevant;
use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Default)]
pub struct WatcherState(Mutex<Option<Debouncer<notify::RecommendedWatcher>>>);

#[derive(Clone, Serialize)]
struct Changed {
    id: String,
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
