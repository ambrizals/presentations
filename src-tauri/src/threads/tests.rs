use crate::deck::test_support::create_registered;
use crate::library::infrastructure::decks_registry::Decks;
use crate::threads::application::*;
use crate::deck::infrastructure::file_store::deck_dir;
use crate::threads::domain::{valid_thread_id, MAX_THREAD_BYTES};
use std::fs;
use std::path::Path;
use tempfile::tempdir;

fn deck(decks: &Decks, root: &Path) -> String {
    create_registered(decks, root, "Tata Surya!", "en")
}

#[test]
fn thread_ids_are_restricted() {
    for bad in ["", "../x", "a/b", "A", "x.json", "a b", &"x".repeat(65)] {
        assert!(!valid_thread_id(bad), "{bad}");
    }
    assert!(valid_thread_id("t-1_a"));
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert!(thread_save(&decks, &id, "../evil", "{}").is_err());
    assert!(thread_load(&decks, &id, "A").is_err());
    assert!(thread_delete(&decks, &id, "a/b").is_err());
    assert!(thread_save(&decks, "../x", "t1", "{}").is_err());
}

#[test]
fn thread_roundtrip_missing_and_delete() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert_eq!(thread_index_load(&decks, &id).unwrap(), None);
    assert_eq!(thread_load(&decks, &id, "t1").unwrap(), None);
    thread_index_save(&decks, &id, r#"{"active":"t1","threads":[]}"#).unwrap();
    thread_save(&decks, &id, "t1", r#"{"id":"t1","items":[{"role":"user","text":"hi"}]}"#).unwrap();
    assert!(thread_index_load(&decks, &id).unwrap().unwrap().contains("active"));
    assert!(thread_load(&decks, &id, "t1").unwrap().unwrap().contains("hi"));
    thread_delete(&decks, &id, "t1").unwrap();
    assert_eq!(thread_load(&decks, &id, "t1").unwrap(), None);
    thread_delete(&decks, &id, "t1").unwrap(); // menghapus yang tidak ada = ok
    // tersembunyi: tidak memengaruhi daftar presentasi
    assert!(crate::library::infrastructure::presentation_reader::scan(root.path()).unwrap().iter().all(|p| p.id != ".studio"));
}

#[test]
fn thread_payloads_must_be_small_json_objects() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert!(thread_save(&decks, &id, "t1", "[]").is_err());
    assert!(thread_save(&decks, &id, "t1", "not json").is_err());
    assert!(thread_index_save(&decks, &id, "5").is_err());
    let big = format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_THREAD_BYTES));
    assert!(thread_save(&decks, &id, "t1", &big).is_err());
    assert_eq!(thread_load(&decks, &id, "t1").unwrap(), None);
}

#[cfg(unix)]
#[test]
fn thread_folder_symlink_cannot_escape_the_deck() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let outside = tempdir().unwrap();
    let id = deck(&decks, root.path());
    let dir = deck_dir(&decks, &id).unwrap();
    fs::create_dir_all(dir.join(".studio")).unwrap();
    std::os::unix::fs::symlink(outside.path(), dir.join(".studio/threads")).unwrap();
    assert!(thread_save(&decks, &id, "t1", "{}").is_err());
    assert!(thread_index_save(&decks, &id, "{}").is_err());
    assert!(thread_load(&decks, &id, "t1").is_err());
    assert!(fs::read_dir(outside.path()).unwrap().next().is_none());
}

#[test]
fn legacy_chat_is_migrated_once() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = deck(&decks, root.path());
    assert_eq!(chat_load(&decks, &id).unwrap(), None);
    let studio = deck_dir(&decks, &id).unwrap().join(".studio");
    fs::create_dir_all(&studio).unwrap();
    fs::write(studio.join("chat.json"), "[]").unwrap();
    assert_eq!(chat_load(&decks, &id).unwrap(), None); // kosong = tidak perlu migrasi
    fs::write(studio.join("chat.json"), r#"[{"id":"a","role":"user","text":"halo"}]"#).unwrap();
    assert!(chat_load(&decks, &id).unwrap().unwrap().contains("halo"));
    chat_retire_legacy(&decks, &id).unwrap();
    assert_eq!(chat_load(&decks, &id).unwrap(), None);
    assert!(studio.join("chat.json.migrated").is_file());
    chat_retire_legacy(&decks, &id).unwrap(); // idempoten
}
