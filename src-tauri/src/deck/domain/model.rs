//! Data shapes of a deck as the frontend sees them.

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct DeckData {
    pub html: String,
    pub meta: String,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Snapshot {
    pub name: String,
    pub source: String,
    pub ts: u64,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct AssetFile {
    pub path: String,
    pub content: String,
}
