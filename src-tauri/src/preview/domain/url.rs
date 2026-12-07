//! URL parsing for `slide://` requests.

#[derive(Debug, PartialEq)]
pub enum ResolveError {
    Forbidden,
    NotFound,
}


/// Header `Range: bytes=a-b` -> rentang inklusif. `None` bila tidak ada/tidak valid (layani penuh),
/// `Some(Err(()))` bila tidak terpenuhi (416).
pub fn parse_range(header: Option<&str>, len: u64) -> Option<Result<(u64, u64), ()>> {
    let spec = header?.trim().strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None; // multi-range tidak didukung: layani penuh
    }
    let (a, b) = spec.split_once('-')?;
    let (start, end) = match (a.trim(), b.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().ok()?;
            if n == 0 {
                return Some(Err(()));
            }
            (len.saturating_sub(n), len.checked_sub(1)?)
        }
        (from, "") => (from.parse().ok()?, len.checked_sub(1)?),
        (from, to) => (from.parse().ok()?, to.parse::<u64>().ok()?.min(len.saturating_sub(1))),
    };
    if len == 0 || start > end || start >= len {
        return Some(Err(()));
    }
    Some(Ok((start, end)))
}

/// Pecah `/<id>/<file...>` menjadi `(id, file)`; `id` diambil sebelum decoding agar `%2F` tidak bisa memindahkan batasnya.
pub fn split_deck_path(url_path: &str) -> Option<(&str, &str)> {
    let (id, file) = url_path.trim_start_matches('/').split_once('/')?;
    if id.is_empty() || file.is_empty() { None } else { Some((id, file)) }
}
