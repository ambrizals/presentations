//! Reads a deck folder's metadata from disk (`meta.json`, `<title>`, folder name).

use crate::library::domain::presentation::{extract_title, non_empty, Meta, Presentation};
use std::fs;
use std::path::Path;

/// Baca satu folder presentasi. `None` jika tidak ada `index.html`.
pub fn read_presentation(dir: &Path) -> Option<Presentation> {
    let index = dir.join("index.html");
    if !index.is_file() {
        return None;
    }
    let id = dir.file_name()?.to_string_lossy().into_owned();

    // meta.json rusak/tidak ada tidak boleh menggagalkan listing.
    let meta: Meta = fs::read_to_string(dir.join("meta.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let title = non_empty(meta.title)
        .or_else(|| fs::read_to_string(&index).ok().and_then(|h| extract_title(&h)))
        .unwrap_or_else(|| id.clone());

    Some(Presentation {
        id,
        title,
        description: non_empty(meta.description),
        author: non_empty(meta.author),
        date: non_empty(meta.date),
        thumbnail: non_empty(meta.thumbnail),
    })
}

/// Scan sub-folder langsung dari `root`; folder tersembunyi (diawali '.') dilewati.
pub fn scan(root: &Path) -> std::io::Result<Vec<Presentation>> {
    let mut list = Vec::new();
    for entry in fs::read_dir(root)? {
        let path = entry?.path();
        let hidden = path
            .file_name()
            .map(|n| n.to_string_lossy().starts_with('.'))
            .unwrap_or(true);
        if hidden || !path.is_dir() {
            continue;
        }
        if let Some(p) = read_presentation(&path) {
            list.push(p);
        }
    }
    list.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(list)
}
