//! Pure deck rules: ids, limits, allow-lists and name parsing.

use crate::deck::domain::model::{AssetFile, Snapshot};
use crate::shared::error::{AppError, AppResult};
use std::path::{Component, Path};

pub(crate) const HISTORY_DIR: &str = ".studio/history";
pub(crate) const HISTORY_KEEP: usize = 30;
/// Autosave manual beruntun dalam jendela ini tidak membuat snapshot baru.
pub(crate) const MANUAL_SNAPSHOT_GAP_MS: u128 = 30_000;
pub(crate) const MAX_HTML_BYTES: usize = 2_000_000;
pub(crate) const MAX_ASSET_BYTES: usize = 200_000;
pub(crate) const ASSET_EXTS: [&str; 5] = ["svg", "css", "js", "json", "txt"];

pub fn slugify(title: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in title.trim().chars() {
        if c.is_alphanumeric() {
            out.extend(c.to_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out = out.trim_matches('-').to_string();
    let out: String = out.chars().take(60).collect();
    if out.is_empty() { "presentasi".into() } else { out }
}


pub(crate) fn parse_snapshot(name: &str) -> Option<Snapshot> {
    let stem = name.strip_suffix(".html")?;
    let (ts, source) = stem.split_once('-')?;
    Some(Snapshot { name: name.to_string(), source: source.to_string(), ts: ts.parse().ok()? })
}


pub(crate) fn clean_source(source: &str) -> AppResult<&str> {
    match source {
        "ai" | "manual" | "restore" => Ok(source),
        _ => Err(AppError::new("deck.invalid_source")),
    }
}

pub(crate) const MEDIA_EXTS: [&str; 12] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "mp4", "webm", "mp3", "wav", "ogg", "m4a"];
pub(crate) const MAX_MEDIA_BYTES: u64 = 50_000_000;

pub(crate) fn sanitize_stem(stem: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in stem.chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            out.push(c.to_ascii_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out: String = out.trim_matches('-').chars().take(40).collect();
    if out.is_empty() { "media".into() } else { out }
}

/// Pre-IO checks of one AI asset: only `assets/<...>`, allow-listed extension, bounded size.
pub(crate) fn validate_asset(f: &AssetFile) -> AppResult<()> {
    let rel = Path::new(&f.path);
    let comps: Vec<_> = rel.components().collect();
    let normal = !comps.is_empty() && comps.iter().all(|c| matches!(c, Component::Normal(_)));
    let in_assets = comps.first().is_some_and(|c| c.as_os_str() == "assets") && comps.len() >= 2;
    let ext_ok = rel
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| ASSET_EXTS.contains(&e.to_ascii_lowercase().as_str()));
    if !normal || !in_assets || !ext_ok || f.path.contains(['\\', '\0']) {
        return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
    }
    if f.content.len() > MAX_ASSET_BYTES {
        return Err(AppError::new("deck.asset_too_large").with("path", &f.path));
    }
    Ok(())
}
