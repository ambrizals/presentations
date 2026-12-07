//! Use case: validasi balasan terhadap izin mode, simpan aset dan meta, lalu tulis index.html (dengan snapshot).

use crate::ai::domain::modes::Permissions;
use crate::ai::domain::reply::{asset_refs, Reply, validate_reply};
use crate::ai::infrastructure::pending::PendingStore;
use crate::deck::application::{assets as deck_assets, files as deck_files};
use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};

#[derive(serde::Serialize, Debug)]
pub struct Applied {
    /// `index.html` baru; `None` bila balasan hanya menyentuh aset/meta.
    pub html: Option<String>,
    pub assets: Vec<String>,
    pub meta: Option<String>,
}

/// Validasi lengkap lebih dulu (terpotong, izin, html, meta), lalu tulis aset, meta, dan index.html terakhir.
/// Gagal validasi = tidak ada yang berubah.
pub fn apply_reply(decks: &Decks, id: &str, reply: Reply, stop: Option<&str>, perms: &Permissions) -> AppResult<Applied> {
    let meta = validate_reply(&reply, stop, perms)?;
    ensure_assets_exist(decks, id, &reply)?;
    let assets = deck_assets::write_assets(decks, id, &reply.files)?;
    if let Some(m) = &meta {
        deck_files::update_meta(decks, id, m)?;
    }
    if let Some(html) = &reply.html {
        deck_files::write(decks, id, html, "ai")?;
    }
    Ok(Applied { html: reply.html, assets, meta })
}

/// HTML tidak boleh merujuk `assets/...` yang tidak ada: tidak di disk dan tidak dikirim dalam balasan ini.
/// Tanpa pemeriksaan ini gambar rusak diam-diam (model sering menyebut file tetapi lupa mengeluarkan blok `file:`).
fn ensure_assets_exist(decks: &Decks, id: &str, reply: &Reply) -> AppResult<()> {
    let Some(html) = &reply.html else { return Ok(()) };
    let dir = deck_dir(decks, id)?;
    for r in asset_refs(html) {
        let sent = reply.files.iter().any(|f| f.path == r);
        if !sent && (r.contains("..") || !dir.join(&r).is_file()) {
            return Err(AppError::new("ai.asset_missing").with("path", &r));
        }
    }
    Ok(())
}

/// Terapkan balasan yang tadi ditahan untuk ditinjau. Divalidasi ulang; entri habis setelah dipakai.
pub fn apply_pending(decks: &Decks, pending: &PendingStore, id: &str, request_id: &str) -> AppResult<Applied> {
    let p = pending.take(id, request_id).ok_or_else(|| AppError::new("ai.no_pending"))?;
    apply_reply(decks, id, p.reply, None, &p.perms)
}

/// Buang balasan yang ditahan tanpa menulis apa pun.
pub fn discard_pending(pending: &PendingStore, id: &str, request_id: &str) {
    let _ = pending.take(id, request_id);
}
