//! Safe file access inside one deck folder, with Range support.

use crate::preview::domain::url::{parse_range, ResolveError};
use crate::preview::interface::{response, response_with};
use percent_encoding::percent_decode_str;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};

/// Petakan path berkas di dalam deck (`<file...>`, tanpa id) ke file nyata di dalam folder deck `root`.
/// Menolak segmen `..`, path absolut, dan symlink yang keluar dari `root`.
pub fn resolve(root: &Path, url_path: &str) -> Result<PathBuf, ResolveError> {
    let decoded = percent_decode_str(url_path)
        .decode_utf8()
        .map_err(|_| ResolveError::Forbidden)?;
    let rel = decoded.trim_start_matches('/');
    if rel.is_empty() || rel.contains('\0') {
        return Err(ResolveError::NotFound);
    }
    let rel_path = Path::new(rel);
    if rel_path.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(ResolveError::Forbidden);
    }
    let root = root.canonicalize().map_err(|_| ResolveError::NotFound)?;
    let full = root
        .join(rel_path)
        .canonicalize()
        .map_err(|_| ResolveError::NotFound)?;
    if !full.starts_with(&root) {
        return Err(ResolveError::Forbidden);
    }
    if !full.is_file() {
        return Err(ResolveError::NotFound);
    }
    Ok(full)
}


/// Layani berkas biasa; mendukung Range agar video/audio bisa diputar dan di-seek di WKWebView.
pub(crate) fn serve_file(file: &Path, mime: &str, range: Option<&str>) -> http::Response<Vec<u8>> {
    let accept = ("Accept-Ranges", "bytes".to_string());
    let Ok(mut f) = fs::File::open(file) else { return response(404, "text/plain", b"not found".to_vec()) };
    let Ok(len) = f.metadata().map(|m| m.len()) else { return response(404, "text/plain", b"not found".to_vec()) };
    match parse_range(range, len) {
        None => {
            let mut body = Vec::with_capacity(len as usize);
            if f.read_to_end(&mut body).is_err() {
                return response(404, "text/plain", b"not found".to_vec());
            }
            response_with(200, mime, body, &[accept])
        }
        Some(Err(())) => response_with(416, "text/plain", Vec::new(), &[accept, ("Content-Range", format!("bytes */{len}"))]),
        Some(Ok((start, end))) => {
            let mut body = vec![0u8; (end - start + 1) as usize];
            if f.seek(SeekFrom::Start(start)).and_then(|_| f.read_exact(&mut body)).is_err() {
                return response(404, "text/plain", b"not found".to_vec());
            }
            response_with(206, mime, body, &[accept, ("Content-Range", format!("bytes {start}-{end}/{len}"))])
        }
    }
}
