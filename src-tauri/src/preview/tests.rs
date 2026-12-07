use crate::library::infrastructure::decks_registry::Decks;
use crate::preview::domain::bridge::inject_bridge;
use crate::preview::domain::mode::{parse_mode, wants_draft, Mode};
use crate::preview::domain::url::{parse_range, split_deck_path, ResolveError};
use crate::preview::infrastructure::files::resolve;
use crate::preview::interface::handle;
use std::fs;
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
