//! Use case: ringkas percakapan lama menjadi memori singkat.

use crate::ai::domain::compaction::{compact_messages, compact_system};
use crate::ai::domain::prompt::ChatMsg;
use crate::ai::domain::provider::AiSettings;
use crate::ai::infrastructure::provider_client::complete;
use crate::shared::error::{AppError, AppResult};

pub async fn compact(s: &AiSettings, prev: Option<&str>, msgs: &[ChatMsg]) -> AppResult<String> {
    if !msgs.iter().any(|m| !m.content.trim().is_empty()) {
        return Err(AppError::new("ai.nothing_to_compact"));
    }
    complete(s, compact_system(), &compact_messages(prev, msgs), 1024).await
}
