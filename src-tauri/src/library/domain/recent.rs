//! Deck history rules: entries, ordering, the stable deck id.

use serde::{Deserialize, Serialize};
use std::path::Path;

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
