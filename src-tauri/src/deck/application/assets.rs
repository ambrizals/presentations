//! Use cases for files under `assets/`: AI-generated assets and imported media.

use crate::deck::domain::model::AssetFile;
use crate::deck::domain::rules::{sanitize_stem, validate_asset, MAX_MEDIA_BYTES, MEDIA_EXTS};
use crate::deck::infrastructure::file_store::deck_dir;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};
use crate::shared::fs::atomic_write;
use std::fs;
use std::path::Path;

/// Simpan aset dari AI. Hanya `assets/<...>` dengan ekstensi allowlist dan ukuran terbatas.
pub fn write_assets(decks: &Decks, id: &str, files: &[AssetFile]) -> AppResult<Vec<String>> {
    let dir = deck_dir(decks, id)?;
    let mut written = Vec::new();
    for f in files {
        validate_asset(f)?;
        let rel = Path::new(&f.path);
        let target = dir.join(rel);
        let parent = target.parent().ok_or_else(|| AppError::new("deck.asset_invalid"))?;
        fs::create_dir_all(parent).map_err(AppError::io)?;
        let parent_real = parent.canonicalize().map_err(AppError::io)?;
        if !parent_real.starts_with(&dir) {
            return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
        }
        let target = parent_real.join(target.file_name().ok_or_else(|| AppError::new("deck.asset_invalid"))?);
        if target.is_symlink() {
            return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
        }
        atomic_write(&target, f.content.as_bytes())?;
        written.push(f.path.clone());
    }
    Ok(written)
}

/// Salin berkas media pilihan pengguna ke `assets/` presentasi. Mengembalikan path relatif (`assets/<nama>`).
pub fn import_asset(decks: &Decks, id: &str, source: &Path) -> AppResult<String> {
    import_asset_limited(decks, id, source, MAX_MEDIA_BYTES)
}

pub(crate) fn import_asset_limited(decks: &Decks, id: &str, source: &Path, limit: u64) -> AppResult<String> {
    let dir = deck_dir(decks, id)?;
    let meta = fs::symlink_metadata(source).map_err(|_| AppError::new("media.not_found"))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(AppError::new("media.not_regular"));
    }
    if meta.len() > limit {
        return Err(AppError::new("media.too_large").with("max_mb", limit / 1_000_000));
    }
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| MEDIA_EXTS.contains(&e.as_str()))
        .ok_or_else(|| AppError::new("media.unsupported").with("allowed", MEDIA_EXTS.join(", ")))?;

    let assets = dir.join("assets");
    fs::create_dir_all(&assets).map_err(AppError::io)?;
    let assets_real = assets.canonicalize().map_err(AppError::io)?;
    if !assets_real.starts_with(&dir) {
        return Err(AppError::new("media.assets_invalid"));
    }
    let stem = sanitize_stem(&source.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
    let mut name = format!("{stem}.{ext}");
    let mut n = 2;
    while assets_real.join(&name).exists() {
        name = format!("{stem}-{n}.{ext}");
        n += 1;
    }
    let target = assets_real.join(&name);
    let tmp = assets_real.join(format!(".{name}.tmp-write"));
    let res = fs::copy(source, &tmp).and_then(|_| fs::rename(&tmp, &target));
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::new("media.copy_failed").with("detail", e));
    }
    Ok(format!("assets/{name}"))
}
