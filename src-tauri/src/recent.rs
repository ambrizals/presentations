//! Riwayat deck yang pernah dibuka + registry `id -> folder`.
//!
//! Satu folder = satu deck, di lokasi mana pun. Frontend/protokol hanya mengenal `id` buram
//! (hash stabil dari path kanonik); path nyata hanya hidup di sini dan di store. Semua akses
//! file lewat `Decks::get` -> `deck::deck_dir`, jadi `id` dari webview tidak pernah dipakai
//! sebagai path.

use crate::error::{AppError, AppResult};
use crate::library;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Batas entri riwayat; yang terlama dibuang.
pub const MAX_RECENT: usize = 100;

/// Entri yang disimpan di `settings.json` (key `recent_decks`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RecentEntry {
    pub id: String,
    pub path: String,
    pub last_opened_ms: u64,
}

/// Entri riwayat untuk UI: metadata terbaru dari folder, atau `missing` bila folder sudah hilang.
#[derive(Debug, Serialize, PartialEq)]
pub struct RecentItem {
    pub id: String,
    pub path: String,
    pub title: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    pub thumbnail: Option<String>,
    pub missing: bool,
    pub last_opened_ms: u64,
}

/// Id stabil: FNV-1a 64-bit dari path, 12 karakter hex. Tidak memakai `DefaultHasher`
/// karena hasilnya boleh berubah antar versi Rust, sedangkan id disimpan di riwayat dan state.
pub fn deck_id_for(path: &Path) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in path.to_string_lossy().as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")[..12].to_string()
}

/// Registry `id -> folder` untuk deck yang sedang dikenal (riwayat + yang baru dibuka),
/// plus draft `index.html` di memori untuk deck dengan auto save mati. Draft tidak pernah
/// ditulis ke disk dan hanya disajikan ke iframe Studio (`slide://…?draft=1`).
#[derive(Default)]
pub struct Decks {
    paths: Mutex<HashMap<String, PathBuf>>,
    drafts: Mutex<HashMap<String, String>>,
}

impl Decks {
    pub fn get(&self, id: &str) -> Option<PathBuf> {
        self.paths.lock().unwrap().get(id).cloned()
    }

    /// Daftarkan entri dari riwayat tanpa memeriksa disk (folder bisa saja sedang tidak tersambung).
    pub fn insert_known(&self, entries: &[RecentEntry]) {
        let mut map = self.paths.lock().unwrap();
        for e in entries {
            map.insert(e.id.clone(), PathBuf::from(&e.path));
        }
    }

    /// Validasi folder pilihan pengguna (harus berisi `index.html`) lalu daftarkan.
    /// Mengembalikan `(id, path kanonik)`.
    pub fn register(&self, path: &Path) -> AppResult<(String, PathBuf)> {
        let real = path.canonicalize().map_err(|_| AppError::new("deck.not_found").with("path", path.display()))?;
        if !real.is_dir() {
            return Err(AppError::new("deck.not_found").with("path", path.display()));
        }
        if !real.join("index.html").is_file() {
            return Err(AppError::new("deck.not_a_deck").with("path", real.display()));
        }
        let id = deck_id_for(&real);
        self.paths.lock().unwrap().insert(id.clone(), real.clone());
        Ok((id, real))
    }

    pub fn forget(&self, id: &str) {
        self.paths.lock().unwrap().remove(id);
        self.clear_draft(id);
    }

    pub fn set_draft(&self, id: &str, html: String) {
        self.drafts.lock().unwrap().insert(id.to_string(), html);
    }

    pub fn draft(&self, id: &str) -> Option<String> {
        self.drafts.lock().unwrap().get(id).cloned()
    }

    pub fn clear_draft(&self, id: &str) {
        self.drafts.lock().unwrap().remove(id);
    }
}

/// Pindahkan/tambahkan entri ke posisi paling atas dan pangkas ke `MAX_RECENT`.
pub fn touch(list: &mut Vec<RecentEntry>, entry: RecentEntry) {
    list.retain(|e| e.id != entry.id);
    list.insert(0, entry);
    list.truncate(MAX_RECENT);
}

pub fn remove(list: &mut Vec<RecentEntry>, id: &str) -> bool {
    let before = list.len();
    list.retain(|e| e.id != id);
    list.len() != before
}

/// Metadata untuk UI. Folder yang hilang tetap ditampilkan dengan nama foldernya.
pub fn describe(entry: &RecentEntry) -> RecentItem {
    let path = Path::new(&entry.path);
    match library::read_presentation(path) {
        Some(p) => RecentItem {
            id: entry.id.clone(),
            path: entry.path.clone(),
            title: p.title,
            description: p.description,
            author: p.author,
            date: p.date,
            thumbnail: p.thumbnail,
            missing: false,
            last_opened_ms: entry.last_opened_ms,
        },
        None => RecentItem {
            id: entry.id.clone(),
            path: entry.path.clone(),
            title: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| entry.path.clone()),
            description: None,
            author: None,
            date: None,
            thumbnail: None,
            missing: true,
            last_opened_ms: entry.last_opened_ms,
        },
    }
}

/// Migrasi satu kali dari model lama (satu folder library berisi banyak deck): setiap deck
/// di dalamnya masuk riwayat. Mengembalikan pasangan `(id lama = nama folder, id baru)` agar
/// state viewer ikut dipindahkan.
pub fn migrate_library(root: &Path, list: &mut Vec<RecentEntry>, now_ms: u64) -> Vec<(String, String)> {
    let Ok(found) = library::scan(root) else { return Vec::new() };
    let mut moved = Vec::new();
    for (i, p) in found.into_iter().enumerate() {
        let Ok(real) = root.join(&p.id).canonicalize() else { continue };
        let id = deck_id_for(&real);
        if list.iter().any(|e| e.id == id) {
            continue; // sudah ada di riwayat: jangan menimpa waktu bukanya
        }
        // Waktu dikurangi indeks supaya urutan judul dari scan tetap terjaga.
        let entry = RecentEntry { id: id.clone(), path: real.to_string_lossy().into_owned(), last_opened_ms: now_ms.saturating_sub(i as u64) };
        touch(list, entry);
        moved.push((p.id, id));
    }
    list.sort_by(|a, b| b.last_opened_ms.cmp(&a.last_opened_ms));
    moved
}

#[cfg(test)]
mod tests {
    use super::*;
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
