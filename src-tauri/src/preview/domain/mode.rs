//! How a deck document is served.

/// Cara dokumen disajikan: Viewer biasa, mode edit (Studio), atau thumbnail.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub enum Mode {
    #[default]
    Viewer,
    Edit,
    Thumb,
}

/// `draft=1`: Studio meminta `index.html` dari draft di memori (bila ada), bukan dari disk.
pub fn wants_draft(query: Option<&str>) -> bool {
    query.is_some_and(|q| q.split('&').any(|kv| kv == "draft=1"))
}

/// Baca `mode` dari query string; nilai tak dikenal = Viewer.
pub fn parse_mode(query: Option<&str>) -> Mode {
    match query.and_then(|q| q.split('&').find_map(|kv| kv.strip_prefix("mode="))) {
        Some("edit") => Mode::Edit,
        Some("thumb") => Mode::Thumb,
        _ => Mode::Viewer,
    }
}
