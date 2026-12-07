//! Rules for conversation (thread) payloads and ids.

use crate::shared::error::{AppError, AppResult};

pub(crate) const MAX_THREAD_BYTES: usize = 1_000_000;

pub fn valid_thread_id(t: &str) -> bool {
    !t.is_empty() && t.len() <= 64 && t.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_'))
}

/// `index = true` untuk indeks thread, `false` untuk satu thread; hanya memengaruhi kode galatnya.
pub(crate) fn require_object(json: &str, index: bool) -> AppResult<()> {
    if json.len() > MAX_THREAD_BYTES {
        return Err(AppError::new(if index { "thread.index_too_large" } else { "thread.too_large" }));
    }
    match serde_json::from_str::<serde_json::Value>(json) {
        Ok(v) if v.is_object() => Ok(()),
        _ => Err(AppError::new(if index { "thread.index_invalid" } else { "thread.invalid" })),
    }
}
