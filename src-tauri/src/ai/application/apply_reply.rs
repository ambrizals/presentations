//! Use case: validasi balasan, simpan aset, lalu tulis index.html (dengan snapshot).

use crate::ai::domain::reply::{Reply, validate_html};
use crate::deck::application::{assets as deck_assets, files as deck_files};
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;

pub struct Applied {
    pub html: String,
    pub assets: Vec<String>,
}

/// Validasi, simpan aset, lalu tulis index.html (dengan snapshot). Gagal = tidak ada perubahan pada index.html.
pub fn apply_reply(decks: &Decks, id: &str, reply: Reply, stop: Option<&str>) -> AppResult<Applied> {
    validate_html(&reply, stop)?;
    let assets = deck_assets::write_assets(decks, id, &reply.files)?;
    let html = reply.html.unwrap_or_default();
    deck_files::write(decks, id, &html, "ai")?;
    Ok(Applied { html, assets })
}
