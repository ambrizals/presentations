mod recent {
    use crate::library::application::migrate::migrate_library;
    use crate::library::application::recent::describe;
    use crate::library::domain::recent::*;
    use crate::library::infrastructure::decks_registry::Decks;
    use std::path::Path;
    use std::fs;
    use tempfile::tempdir;

    fn deck_at(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("index.html"), "<title>T</title>").unwrap();
    }

    fn entry(id: &str, ts: u64) -> RecentEntry {
        RecentEntry { id: id.into(), path: format!("/x/{id}"), last_opened_ms: ts }
    }

    #[test]
    fn id_is_stable_short_hex_and_differs_per_path() {
        let a = deck_id_for(Path::new("/a/foo"));
        assert_eq!(a, deck_id_for(Path::new("/a/foo")));
        assert_ne!(a, deck_id_for(Path::new("/b/foo")), "folder bernama sama di lokasi berbeda tidak boleh bentrok");
        assert_eq!(a.len(), 12);
        assert!(a.bytes().all(|b| b.is_ascii_hexdigit()));
        // nilai tetap: id tersimpan di riwayat/state, jangan sampai berubah diam-diam
        assert_eq!(deck_id_for(Path::new("")), "cbf29ce48422");
    }

    #[test]
    fn register_requires_an_existing_deck_folder() {
        let tmp = tempdir().unwrap();
        let decks = Decks::default();
        assert_eq!(decks.register(&tmp.path().join("nope")).unwrap_err().code, "deck.not_found");
        fs::create_dir(tmp.path().join("plain")).unwrap();
        assert_eq!(decks.register(&tmp.path().join("plain")).unwrap_err().code, "deck.not_a_deck");
        fs::write(tmp.path().join("file.txt"), "x").unwrap();
        assert!(decks.register(&tmp.path().join("file.txt")).is_err());
        deck_at(&tmp.path().join("ok"));
        let (id, real) = decks.register(&tmp.path().join("ok")).unwrap();
        assert_eq!(decks.get(&id), Some(real.clone()));
        assert_eq!(id, deck_id_for(&real));
        // lewat jalur yang berbeda (mis. ./) hasilnya id yang sama
        let (again, _) = decks.register(&tmp.path().join("ok/../ok")).unwrap();
        assert_eq!(again, id);
        decks.forget(&id);
        assert_eq!(decks.get(&id), None);
        assert_eq!(decks.get("../etc"), None);
    }

    #[test]
    fn drafts_live_in_memory_per_id_and_are_dropped_with_the_deck() {
        let decks = Decks::default();
        assert_eq!(decks.draft("a"), None);
        decks.set_draft("a", "<p>1</p>".into());
        decks.set_draft("a", "<p>2</p>".into());
        decks.set_draft("b", "<p>b</p>".into());
        assert_eq!(decks.draft("a").as_deref(), Some("<p>2</p>"));
        decks.clear_draft("a");
        assert_eq!(decks.draft("a"), None);
        assert_eq!(decks.draft("b").as_deref(), Some("<p>b</p>"));
        decks.forget("b");
        assert_eq!(decks.draft("b"), None);
    }

    #[test]
    fn touch_moves_to_front_dedupes_and_caps() {
        let mut list = vec![entry("a", 1), entry("b", 2)];
        touch(&mut list, entry("b", 9));
        assert_eq!(list.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["b", "a"]);
        assert_eq!(list[0].last_opened_ms, 9);
        for i in 0..(MAX_RECENT + 20) {
            touch(&mut list, entry(&format!("n{i}"), i as u64));
        }
        assert_eq!(list.len(), MAX_RECENT);
        assert_eq!(list[0].id, format!("n{}", MAX_RECENT + 19));
        assert!(!list.iter().any(|e| e.id == "a"));
    }

    #[test]
    fn remove_reports_whether_something_was_removed() {
        let mut list = vec![entry("a", 1)];
        assert!(!remove(&mut list, "zzz"));
        assert!(remove(&mut list, "a"));
        assert!(list.is_empty());
    }

    #[test]
    fn describe_reads_current_metadata_and_flags_missing_folders() {
        let tmp = tempdir().unwrap();
        let dir = tmp.path().join("slides");
        deck_at(&dir);
        fs::write(dir.join("meta.json"), r#"{"title":"Judul Baru","author":"Me"}"#).unwrap();
        let e = RecentEntry { id: "i1".into(), path: dir.to_string_lossy().into_owned(), last_opened_ms: 5 };
        let item = describe(&e);
        assert!(!item.missing);
        assert_eq!((item.title.as_str(), item.author.as_deref(), item.id.as_str()), ("Judul Baru", Some("Me"), "i1"));
        fs::remove_dir_all(&dir).unwrap();
        let gone = describe(&e);
        assert!(gone.missing);
        assert_eq!(gone.title, "slides");
    }

    #[test]
    fn migrating_the_old_library_adds_each_deck_once_and_maps_old_ids() {
        let tmp = tempdir().unwrap();
        deck_at(&tmp.path().join("alpha"));
        deck_at(&tmp.path().join("beta"));
        fs::create_dir(tmp.path().join("not-a-deck")).unwrap();
        let mut list = Vec::new();
        let moved = migrate_library(tmp.path(), &mut list, 1_000);
        assert_eq!(list.len(), 2);
        let mut old: Vec<_> = moved.iter().map(|(o, _)| o.as_str()).collect();
        old.sort();
        assert_eq!(old, ["alpha", "beta"]);
        for (o, n) in &moved {
            let real = tmp.path().join(o).canonicalize().unwrap();
            assert_eq!(*n, deck_id_for(&real));
        }
        // dijalankan lagi: tidak menggandakan
        assert!(migrate_library(tmp.path(), &mut list, 2_000).is_empty());
        assert_eq!(list.len(), 2);
        // library yang sudah tidak ada: tidak panik
        assert!(migrate_library(&tmp.path().join("gone"), &mut list, 3_000).is_empty());
    }
}

mod presentation {
    use crate::library::domain::presentation::extract_title;
    use crate::library::infrastructure::presentation_reader::scan;
    use std::fs;
    use std::path::Path;
    use tempfile::tempdir;

    fn write(dir: &Path, name: &str, content: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join(name), content).unwrap();
    }

    #[test]
    fn title_extraction() {
        assert_eq!(extract_title("<html><TITLE> Hi </TITLE>"), Some("Hi".into()));
        assert_eq!(extract_title("<title></title>"), None);
        assert_eq!(extract_title("<p>x</p>"), None);
    }

    #[test]
    fn meta_wins_then_html_title_then_folder_name() {
        let root = tempdir().unwrap();
        let a = root.path().join("a");
        write(&a, "index.html", "<title>From HTML</title>");
        write(&a, "meta.json", r#"{"title":"From Meta","author":"Me"}"#);
        let b = root.path().join("b");
        write(&b, "index.html", "<title>From HTML</title>");
        let c = root.path().join("c");
        write(&c, "index.html", "<p>no title</p>");
        // meta.json rusak -> fallback
        write(&c, "meta.json", "{ not json");

        let list = scan(root.path()).unwrap();
        let titles: Vec<_> = list.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, vec!["c", "From HTML", "From Meta"]);
        assert_eq!(list[2].author.as_deref(), Some("Me"));
    }

    #[test]
    fn skips_folders_without_index_hidden_and_files() {
        let root = tempdir().unwrap();
        write(&root.path().join("empty"), "notes.txt", "x");
        write(&root.path().join(".hidden"), "index.html", "<title>h</title>");
        write(root.path(), "index.html", "<title>root file</title>");
        assert!(scan(root.path()).unwrap().is_empty());
    }
}
