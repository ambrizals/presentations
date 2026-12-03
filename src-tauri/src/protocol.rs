use crate::recent::Decks;
use percent_encoding::percent_decode_str;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};

/// Script yang di-inject di awal index.html (sebelum script template):
/// - `window.deckState`: state persisten per presentasi lewat aplikasi (postMessage).
/// - Esc diteruskan ke host; fokus diberikan ke iframe.
const BRIDGE: &str = r#"<script>
(function () {
  var cache = {};
  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });
  var timer = setTimeout(function () { resolveReady(); }, 1500);
  window.addEventListener('message', function (e) {
    // Host meminta lompat ke slide tertentu (id atau nomor).
    if (e.source === parent && e.data && e.data.type === 'deck:goto' && window.Deck && window.Deck.goto) {
      window.Deck.goto(String(e.data.hash));
      return;
    }
    if (e.source !== parent || !e.data || e.data.type !== 'state:loaded') return;
    cache = e.data.state || {};
    clearTimeout(timer);
    resolveReady();
  });
  window.deckState = {
    ready: ready,
    get: function (key, fallback) { return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : fallback; },
    set: function (key, value) {
      cache[key] = value;
      parent.postMessage({ type: 'state:set', key: key, value: value }, '*');
    }
  };
  parent.postMessage({ type: 'state:load' }, '*');
  window.addEventListener('load', function () { window.focus(); });
  // Laporkan slide aktif ke host (hash tak terbaca dari luar karena origin sandbox opaque).
  document.addEventListener('slidechange', function (e) {
    var d = e.detail || {};
    parent.postMessage({ type: 'slide', hash: String(d.id || (d.index + 1)) }, '*');
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { parent.postMessage({ type: 'exit' }, '*'); }
  });
})();
</script>"#;

/// Varian ringan untuk thumbnail: tanpa state/postMessage/keyboard, animasi dimatikan, media diam.
const THUMB_BRIDGE: &str = r#"<script>
(function () {
  window.deckState = { ready: Promise.resolve(), get: function (k, f) { return f; }, set: function () {} };
  try { HTMLMediaElement.prototype.play = function () { return Promise.resolve(); }; } catch (e) {}
  var st = document.createElement('style');
  st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' +
    '#progress{display:none!important}html,body{pointer-events:none!important;overflow:hidden!important}';
  document.documentElement.appendChild(st);
  window.addEventListener('keydown', function (e) { e.stopImmediatePropagation(); }, true);
})();
</script>"#;

/// Skrip editor visual (hanya di mode edit; Viewer tidak pernah memuatnya).
const EDITOR_GEOM: &str = include_str!("editor-geom.js");
const FLOW_GEOM: &str = include_str!("flow-geom.js");
const EDITOR: &str = include_str!("editor.js");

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

#[derive(Debug, PartialEq)]
pub enum ResolveError {
    Forbidden,
    NotFound,
}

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

/// Sisipkan BRIDGE tepat setelah tag `<head>` (atau `<html>`); jika tidak ada, di awal dokumen.
/// Harus sebelum script template agar `window.deckState` sudah tersedia.
pub fn inject_bridge(html: &str, mode: Mode) -> String {
    let script = match mode {
        Mode::Viewer => BRIDGE.to_string(),
        Mode::Edit => format!("{BRIDGE}<script>\n{EDITOR_GEOM}\n{FLOW_GEOM}\n{EDITOR}\n</script>"),
        Mode::Thumb => THUMB_BRIDGE.to_string(),
    };
    let lower = html.to_ascii_lowercase();
    for tag in ["<head", "<html"] {
        if let Some(i) = lower.find(tag) {
            // Pastikan tag penuh (bukan "<header"): karakter berikutnya harus '>' / spasi.
            let next = lower.as_bytes().get(i + tag.len()).copied();
            if matches!(next, Some(b'>') | Some(b' ') | Some(b'\n') | Some(b'\t') | Some(b'\r')) {
                if let Some(close) = lower[i..].find('>') {
                    let at = i + close + 1;
                    return format!("{}{}{}", &html[..at], script, &html[at..]);
                }
            }
        }
    }
    format!("{}{}", script, html)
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

fn response(status: u16, mime: &str, body: Vec<u8>) -> http::Response<Vec<u8>> {
    response_with(status, mime, body, &[])
}

fn response_with(status: u16, mime: &str, body: Vec<u8>, extra: &[(&str, String)]) -> http::Response<Vec<u8>> {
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

/// Pecah `/<id>/<file...>` menjadi `(id, file)`; `id` diambil sebelum decoding agar `%2F` tidak bisa memindahkan batasnya.
pub fn split_deck_path(url_path: &str) -> Option<(&str, &str)> {
    let (id, file) = url_path.trim_start_matches('/').split_once('/')?;
    if id.is_empty() || file.is_empty() { None } else { Some((id, file)) }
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

/// Layani berkas biasa; mendukung Range agar video/audio bisa diputar dan di-seek di WKWebView.
fn serve_file(file: &Path, mime: &str, range: Option<&str>) -> http::Response<Vec<u8>> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn serves_inside_deck_and_blocks_traversal() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("deck");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("index.html"), "<body></body>").unwrap();
        fs::write(tmp.path().join("secret.txt"), "s").unwrap();

        assert!(resolve(&root, "/index.html").is_ok());
        assert_eq!(resolve(&root, "/../secret.txt"), Err(ResolveError::Forbidden));
        assert_eq!(resolve(&root, "/%2e%2e/secret.txt"), Err(ResolveError::Forbidden));
        assert_eq!(resolve(&root, "/missing.css"), Err(ResolveError::NotFound));
    }

    #[cfg(unix)]
    #[test]
    fn blocks_symlink_escaping_deck() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("deck");
        fs::create_dir_all(&root).unwrap();
        fs::write(tmp.path().join("secret.txt"), "s").unwrap();
        std::os::unix::fs::symlink(tmp.path().join("secret.txt"), root.join("link.txt")).unwrap();
        assert_eq!(resolve(&root, "/link.txt"), Err(ResolveError::Forbidden));
    }

    #[test]
    fn url_is_split_into_id_and_file() {
        assert_eq!(split_deck_path("/abc123/index.html"), Some(("abc123", "index.html")));
        assert_eq!(split_deck_path("/abc/assets/a.png"), Some(("abc", "assets/a.png")));
        assert_eq!(split_deck_path("/abc"), None);
        assert_eq!(split_deck_path("/abc/"), None);
        assert_eq!(split_deck_path("/"), None);
    }

    /// Deck terdaftar di folder sembarang; kembalikan `(tmp, decks, id)`.
    fn registered_deck(index: &str) -> (tempfile::TempDir, Decks, String) {
        let tmp = tempdir().unwrap();
        let dir = tmp.path().join("any-name");
        fs::create_dir_all(dir.join("assets")).unwrap();
        fs::write(dir.join("index.html"), index).unwrap();
        let decks = Decks::default();
        let (id, _) = decks.register(&dir).unwrap();
        (tmp, decks, id)
    }

    #[test]
    fn unknown_decks_and_bad_urls_are_404() {
        let (_tmp, decks, id) = registered_deck("<body></body>");
        assert_eq!(handle(&decks, "/nope/index.html", None, None).status(), 404);
        assert_eq!(handle(&decks, "/any-name/index.html", None, None).status(), 404, "nama folder bukan id");
        assert_eq!(handle(&decks, &format!("/{id}"), None, None).status(), 404);
        assert_eq!(handle(&decks, &format!("/{id}/../x"), None, None).status(), 403);
        assert_eq!(handle(&decks, &format!("/{id}/index.html"), None, None).status(), 200);
    }

    #[test]
    fn bridge_injected_right_after_head() {
        let out = inject_bridge("<!doctype html><html><head><title>t</title></head><body><script>x</script></body></html>", Mode::Viewer);
        let bridge = out.find("deckState").unwrap();
        assert!(out.find("<head>").unwrap() < bridge);
        assert!(bridge < out.find("<title>").unwrap());
    }

    #[test]
    fn bridge_reports_slide_changes_to_host() {
        let out = inject_bridge("<head></head>", Mode::Viewer);
        assert!(out.contains("'slidechange'") && out.contains("type: 'slide'"));
    }

    #[test]
    fn range_header_parsing() {
        assert_eq!(parse_range(None, 100), None);
        assert_eq!(parse_range(Some("bytes=0-9"), 100), Some(Ok((0, 9))));
        assert_eq!(parse_range(Some("bytes=90-"), 100), Some(Ok((90, 99))));
        assert_eq!(parse_range(Some("bytes=-10"), 100), Some(Ok((90, 99))));
        assert_eq!(parse_range(Some("bytes=50-500"), 100), Some(Ok((50, 99))));
        assert_eq!(parse_range(Some("bytes=100-"), 100), Some(Err(())));
        assert_eq!(parse_range(Some("bytes=9-5"), 100), Some(Err(())));
        assert_eq!(parse_range(Some("bytes=0-"), 0), None); // berkas kosong: layani penuh
        assert_eq!(parse_range(Some("bytes=0-1,5-6"), 100), None);
        assert_eq!(parse_range(Some("items=0-1"), 100), None);
        assert_eq!(parse_range(Some("bytes=abc-"), 100), None);
    }

    #[test]
    fn serves_partial_content_with_range_and_full_otherwise() {
        let (tmp, decks, id) = registered_deck("<body></body>");
        fs::write(tmp.path().join("any-name/assets/v.mp4"), b"0123456789").unwrap();
        let url = format!("/{id}/assets/v.mp4");
        let get = |r: Option<&str>| handle(&decks, &url, None, r);
        let full = get(None);
        assert_eq!(full.status(), 200);
        assert_eq!(full.body().as_slice(), b"0123456789");
        assert_eq!(full.headers()["Accept-Ranges"], "bytes");
        let part = get(Some("bytes=2-5"));
        assert_eq!(part.status(), 206);
        assert_eq!(part.body().as_slice(), b"2345");
        assert_eq!(part.headers()["Content-Range"], "bytes 2-5/10");
        let tail = get(Some("bytes=-3"));
        assert_eq!(tail.body().as_slice(), b"789");
        let bad = get(Some("bytes=50-"));
        assert_eq!(bad.status(), 416);
        assert_eq!(bad.headers()["Content-Range"], "bytes */10");
    }

    #[test]
    fn viewer_bridge_accepts_goto_commands_from_host_only() {
        let b = inject_bridge("<head></head>", Mode::Viewer);
        assert!(b.contains("deck:goto") && b.contains("e.source === parent"));
    }

    #[test]
    fn mode_is_parsed_from_query_and_defaults_to_viewer() {
        assert_eq!(parse_mode(None), Mode::Viewer);
        assert_eq!(parse_mode(Some("mode=edit")), Mode::Edit);
        assert_eq!(parse_mode(Some("a=1&mode=thumb")), Mode::Thumb);
        assert_eq!(parse_mode(Some("mode=evil")), Mode::Viewer);
        assert_eq!(parse_mode(Some("xmode=edit")), Mode::Viewer);
    }

    #[test]
    fn only_edit_mode_gets_the_editor_and_viewer_never_does() {
        let doc = "<html><head></head><body></body></html>";
        assert!(!inject_bridge(doc, Mode::Viewer).contains("__deckEditor"));
        assert!(!inject_bridge(doc, Mode::Thumb).contains("__deckEditor"));
        assert!(!inject_bridge(doc, Mode::Viewer).contains("DeckGeom"));
        assert!(!inject_bridge(doc, Mode::Thumb).contains("DeckGeom"));
        let edit = inject_bridge(doc, Mode::Edit);
        assert!(edit.contains("__deckEditor") && edit.contains("deckState"));
        let geom = edit.find("var DeckGeom").expect("geometry helper is injected in edit mode");
        assert!(geom < edit.find("__deckEditor").unwrap(), "DeckGeom must be defined before editor.js runs");
        let flow = edit.find("var DeckFlow").expect("flow geometry is injected in edit mode");
        assert!(flow < edit.find("__deckEditor").unwrap(), "DeckFlow must be defined before editor.js runs");
        assert!(!inject_bridge(doc, Mode::Viewer).contains("DeckFlow") && !inject_bridge(doc, Mode::Thumb).contains("DeckFlow"));
    }

    #[test]
    fn thumb_mode_is_inert() {
        let t = inject_bridge("<head></head>", Mode::Thumb);
        assert!(t.contains("pointer-events:none") && t.contains("animation:none"));
        assert!(!t.contains("parent.postMessage"));
        assert!(t.contains("ready: Promise.resolve()"));
    }

    #[test]
    fn draft_is_served_only_when_requested_and_never_to_the_viewer() {
        let (tmp, decks, id) = registered_deck("<html><head></head><body>disk</body></html>");
        let url = format!("/{id}/index.html");
        let body = |q: Option<&str>| String::from_utf8(handle(&decks, &url, q, None).into_body()).unwrap();
        assert!(body(Some("draft=1")).contains("disk"), "tanpa draft: isi disk");
        decks.set_draft(&id, "<html><head></head><body>draft</body></html>".into());
        assert!(body(Some("draft=1")).contains("draft"));
        assert!(body(Some("mode=edit&draft=1")).contains("__deckEditor"), "draft tetap disuntik bridge/editor");
        assert!(body(None).contains("disk"), "Viewer asli membaca disk");
        assert!(body(Some("mode=edit")).contains("disk"));
        assert!(body(Some("draft=0")).contains("disk"));
        // berkas lain bernama index.html di sub-folder tidak ikut diganti draft
        fs::write(tmp.path().join("any-name/assets/index.html"), "<head></head>asset").unwrap();
        let asset = String::from_utf8(handle(&decks, &format!("/{id}/assets/index.html"), Some("draft=1"), None).into_body()).unwrap();
        assert!(asset.contains("asset") && !asset.contains("draft"));
    }

    #[test]
    fn draft_query_is_parsed_strictly() {
        assert!(wants_draft(Some("draft=1")));
        assert!(wants_draft(Some("mode=edit&draft=1")));
        assert!(!wants_draft(None));
        assert!(!wants_draft(Some("draft=10")));
        assert!(!wants_draft(Some("xdraft=1")));
    }

    #[test]
    fn handle_serves_variants_by_query() {
        let (_tmp, decks, id) = registered_deck("<html><head></head><body>x</body></html>");
        let url = format!("/{id}/index.html");
        let body = |q: Option<&str>| String::from_utf8(handle(&decks, &url, q, None).into_body()).unwrap();
        assert!(!body(None).contains("__deckEditor"));
        assert!(body(Some("mode=edit")).contains("__deckEditor"));
        assert!(body(Some("mode=thumb")).contains("pointer-events:none"));
    }

    #[test]
    fn bridge_head_lookup_ignores_header_tag_and_falls_back() {
        let out = inject_bridge("<html><body><header>h</header></body></html>", Mode::Viewer);
        assert!(out.find("deckState").unwrap() < out.find("<body>").unwrap());
        assert!(inject_bridge("<p>plain</p>", Mode::Viewer).starts_with("<script>"));
    }
}
