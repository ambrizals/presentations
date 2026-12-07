//! The `slide://localhost/<id>/<file>` URI-scheme handler (registered in `lib.rs`).

use crate::library::infrastructure::decks_registry::Decks;
use crate::preview::domain::bridge::inject_bridge;
use crate::preview::domain::mode::{parse_mode, wants_draft};
use crate::preview::domain::url::{split_deck_path, ResolveError};
use crate::preview::infrastructure::files::{resolve, serve_file};
use std::fs;

pub(crate) fn response(status: u16, mime: &str, body: Vec<u8>) -> http::Response<Vec<u8>> {
    response_with(status, mime, body, &[])
}

pub(crate) fn response_with(status: u16, mime: &str, body: Vec<u8>, extra: &[(&str, String)]) -> http::Response<Vec<u8>> {
    let mut b = http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        // iframe ber-sandbox punya origin opaque; font/fetch butuh CORS terbuka.
        .header("Access-Control-Allow-Origin", "*")
        // Presentasi sering diedit manual: jangan di-cache.
        .header("Cache-Control", "no-store");
    for (k, v) in extra {
        b = b.header(*k, v.as_str());
    }
    b.body(body).unwrap()
}


pub fn handle(decks: &Decks, url_path: &str, query: Option<&str>, range: Option<&str>) -> http::Response<Vec<u8>> {
    let Some((id, file_path)) = split_deck_path(url_path) else {
        return response(404, "text/plain", b"not found".to_vec());
    };
    let Some(root) = decks.get(id) else {
        return response(404, "text/plain", b"deck not found".to_vec());
    };
    match resolve(&root, file_path) {
        Err(ResolveError::Forbidden) => response(403, "text/plain", b"forbidden".to_vec()),
        Err(ResolveError::NotFound) => response(404, "text/plain", b"not found".to_vec()),
        Ok(file) => {
            let mime = mime_guess::from_path(&file).first_or_octet_stream();
            let is_index = file.file_name().is_some_and(|n| n == "index.html");
            if is_index {
                // Hanya `index.html` di root deck yang punya draft (bukan `assets/index.html`).
                let draft = (wants_draft(query) && file.parent() == root.canonicalize().ok().as_deref())
                    .then(|| decks.draft(id))
                    .flatten();
                let source = match draft {
                    Some(d) => Ok(d),
                    None => fs::read(&file).map(|b| String::from_utf8_lossy(&b).into_owned()),
                };
                return match source {
                    Err(_) => response(404, "text/plain", b"not found".to_vec()),
                    Ok(html) => {
                        let html = inject_bridge(&html, parse_mode(query));
                        response(200, "text/html; charset=utf-8", html.into_bytes())
                    }
                };
            }
            serve_file(&file, mime.as_ref(), range)
        }
    }
}
