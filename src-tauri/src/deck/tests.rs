use crate::deck::application::assets::write_assets;
use crate::deck::application::create::create;
use crate::deck::application::files::{draft_set, read, restore, write};
use crate::deck::application::history::history;
use crate::deck::domain::model::AssetFile;
use crate::deck::domain::rules::{slugify, HISTORY_DIR, HISTORY_KEEP, MAX_ASSET_BYTES, MAX_HTML_BYTES};
use crate::deck::domain::template::{escape_html, localize_html, TEMPLATE_HTML, TEMPLATE_META, TEMPLATE_STRINGS};
use crate::deck::infrastructure::file_store::deck_dir;
use crate::deck::test_support::create_registered;
use crate::library::infrastructure::decks_registry::Decks;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::tempdir;

fn deck(decks: &Decks, root: &Path) -> String {
    create_registered(decks, root, "Tata Surya!", "en")
}

#[test]
fn slug_and_unique_ids() {
    assert_eq!(slugify("  Tata Surya & Planet! "), "tata-surya-planet");
    assert_eq!(slugify("!!!"), "presentasi");
    let root = tempdir().unwrap();
    let name = |p: PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();
    assert_eq!(name(create(root.path(), "Halo", "en").unwrap()), "halo");
    assert_eq!(name(create(root.path(), "Halo", "en").unwrap()), "halo-2");
    assert_eq!(name(create(root.path(), "Halo", "en").unwrap()), "halo-3");
    assert_eq!(create(&root.path().join("missing"), "Halo", "en").unwrap_err().code, "deck.parent_missing");
}

#[test]
fn create_localizes_placeholders_and_falls_back_to_english() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id_deck = create_registered(&decks, root.path(), "Halo", "id");
    let d = read(&decks, &id_deck).unwrap();
    assert!(d.html.contains("Poin Utama") && d.html.contains("Terima Kasih") && !d.html.contains("Key Points"));
    assert!(d.meta.contains("Nama Anda") && d.meta.contains("Halo"));
    let en = read(&decks, &create_registered(&decks, root.path(), "Hello", "en")).unwrap();
    assert!(en.html.contains("Key Points") && en.meta.contains("Your name"));
    let fr = read(&decks, &create_registered(&decks, root.path(), "Salut", "fr")).unwrap();
    assert!(fr.html.contains("Key Points"), "bahasa tak dikenal memakai Inggris");
}

#[test]
fn every_translated_placeholder_exists_in_the_template() {
    let all: serde_json::Value = serde_json::from_str(TEMPLATE_STRINGS).unwrap();
    for (lang, table) in all.as_object().unwrap() {
        for key in table.as_object().unwrap().keys() {
            assert!(TEMPLATE_HTML.contains(key.as_str()) || TEMPLATE_META.contains(key.as_str()), "{lang}: placeholder hilang dari template: {key}");
        }
    }
}

#[test]
fn localized_text_is_escaped_in_html() {
    let html = localize_html("<p>Questions?</p>", "id");
    assert_eq!(html, "<p>Pertanyaan?</p>");
    assert_eq!(escape_html("a<b>&c"), "a&lt;b&gt;&amp;c");
}

#[test]
fn create_uses_template_with_title() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = create_registered(&decks, root.path(), "A <b> & B", "en");
    let d = read(&decks, &id).unwrap();
    assert!(d.html.contains("<title>A &lt;b&gt; &amp; B</title>"));
    assert!(d.html.contains("class=\"slide"));
    assert!(d.meta.contains("A <b> & B"));
    assert!(create(root.path(), "  ", "en").is_err());
}

#[test]
fn write_snapshots_previous_and_skips_noop() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    let before = read(&decks, &id).unwrap().html;
    write(&decks, &id, &before, "ai").unwrap();
    assert!(history(&decks, &id).unwrap().is_empty());
    write(&decks, &id, "<html>v2</html>", "ai").unwrap();
    let h = history(&decks, &id).unwrap();
    assert_eq!(h.len(), 1);
    assert_eq!(h[0].source, "ai");
    assert_eq!(read(&decks, &id).unwrap().html, "<html>v2</html>");
    // restore mengembalikan isi lama dan menyimpan versi saat ini ke riwayat
    let html = restore(&decks, &id, &h[0].name).unwrap();
    assert_eq!(html, before);
    assert_eq!(history(&decks, &id).unwrap().len(), 2);
    assert!(write(&decks, &id, "x", "evil").is_err());
}

#[test]
fn drafts_stay_in_memory_until_a_real_write_clears_them() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    let on_disk = read(&decks, &id).unwrap().html;
    draft_set(&decks, &id, "<html>draft</html>").unwrap();
    assert_eq!(decks.draft(&id).as_deref(), Some("<html>draft</html>"));
    assert_eq!(read(&decks, &id).unwrap().html, on_disk, "draft tidak boleh menyentuh index.html");
    assert!(history(&decks, &id).unwrap().is_empty());
    write(&decks, &id, "<html>saved</html>", "manual").unwrap();
    assert_eq!(decks.draft(&id), None);
    assert_eq!(read(&decks, &id).unwrap().html, "<html>saved</html>");
    // menulis isi yang sama dengan disk juga membersihkan draft (mis. Simpan setelah undo ke versi tersimpan)
    draft_set(&decks, &id, "<html>other</html>").unwrap();
    write(&decks, &id, "<html>saved</html>", "manual").unwrap();
    assert_eq!(decks.draft(&id), None);
}

#[test]
fn drafts_reject_unknown_decks_and_oversize_html() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert_eq!(draft_set(&decks, "nope", "x").unwrap_err().code, "deck.not_found");
    assert!(decks.draft("nope").is_none());
    let big = "x".repeat(MAX_HTML_BYTES + 1);
    assert_eq!(draft_set(&decks, &id, &big).unwrap_err().code, "deck.too_large");
    assert!(decks.draft(&id).is_none());
}

#[test]
fn manual_autosave_is_throttled_but_ai_is_not() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    write(&decks, &id, "1", "manual").unwrap();
    write(&decks, &id, "2", "manual").unwrap();
    write(&decks, &id, "3", "manual").unwrap();
    assert_eq!(history(&decks, &id).unwrap().len(), 1);
    std::thread::sleep(std::time::Duration::from_millis(3));
    write(&decks, &id, "4", "ai").unwrap();
    assert_eq!(history(&decks, &id).unwrap().len(), 2);
}

#[test]
fn history_is_capped() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    let hist = deck_dir(&decks, &id).unwrap().join(HISTORY_DIR);
    fs::create_dir_all(&hist).unwrap();
    for i in 0..40 {
        fs::write(hist.join(format!("{}-ai.html", 1000 + i)), "x").unwrap();
    }
    write(&decks, &id, "new", "ai").unwrap();
    let h = history(&decks, &id).unwrap();
    assert_eq!(h.len(), HISTORY_KEEP);
    assert!(h[0].ts > 1039); // yang terbaru dipertahankan
}

#[test]
fn restore_rejects_bad_names() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert!(restore(&decks, &id, "../../meta.json").is_err());
    assert!(restore(&decks, &id, "1-ai.html/../x").is_err());
    assert!(restore(&decks, &id, "999-ai.html").is_err());
}

#[test]
fn assets_allowlist() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    let f = |p: &str, c: &str| AssetFile { path: p.into(), content: c.into() };
    assert!(write_assets(&decks, &id, &[f("assets/a.svg", "<svg/>")]).is_ok());
    assert!(write_assets(&decks, &id, &[f("assets/sub/b.css", "a{}")]).is_ok());
    for bad in ["../x.svg", "assets/../../x.svg", "/etc/x.svg", "assets/run.exe", "index.svg", "assets/a.html", "assets", "other/a.svg"] {
        assert!(write_assets(&decks, &id, &[f(bad, "x")]).is_err(), "{bad}");
    }
    let big = "x".repeat(MAX_ASSET_BYTES + 1);
    assert!(write_assets(&decks, &id, &[f("assets/big.svg", &big)]).is_err());
}

#[cfg(unix)]
#[test]
fn assets_block_symlink_escape() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let outside = tempdir().unwrap();
    let id = deck(&decks, root.path());
    let dir = deck_dir(&decks, &id).unwrap();
    std::os::unix::fs::symlink(outside.path(), dir.join("assets/out")).unwrap();
    let f = AssetFile { path: "assets/out/x.svg".into(), content: "x".into() };
    assert!(write_assets(&decks, &id, &[f]).is_err());
    assert!(!outside.path().join("x.svg").exists());
}

#[test]
fn deck_dir_only_resolves_registered_ids_of_live_decks() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert!(deck_dir(&decks, &id).is_ok());
    // id yang dikirim webview tidak pernah dianggap path
    for bad in ["", "..", "../x", "/etc", "a/b", "unknown"] {
        assert_eq!(deck_dir(&decks, bad).unwrap_err().code, "deck.not_found", "{bad}");
    }
    // folder dihapus atau index.html hilang -> tidak ditemukan
    let dir = deck_dir(&decks, &id).unwrap();
    fs::remove_file(dir.join("index.html")).unwrap();
    assert!(deck_dir(&decks, &id).is_err());
    fs::remove_dir_all(&dir).unwrap();
    assert!(deck_dir(&decks, &id).is_err());
}

#[test]
fn decks_can_live_in_unrelated_folders() {
    let a = tempdir().unwrap();
    let b = tempdir().unwrap();
    let decks = Decks::default();
    let ia = create_registered(&decks, a.path(), "Sama", "en");
    let ib = create_registered(&decks, b.path(), "Sama", "en");
    assert_ne!(ia, ib, "folder bernama sama di lokasi berbeda harus punya id berbeda");
    write(&decks, &ia, "<html>A</html>", "ai").unwrap();
    assert_eq!(read(&decks, &ia).unwrap().html, "<html>A</html>");
    assert!(read(&decks, &ib).unwrap().html.contains("class=\"slide"));
}
