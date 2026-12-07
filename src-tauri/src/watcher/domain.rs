//! Which file changes matter for the preview.

use std::path::Path;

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
