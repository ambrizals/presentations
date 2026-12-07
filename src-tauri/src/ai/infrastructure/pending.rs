//! Balasan AI yang menunggu peninjauan user (izin `review_first`). Satu entri per deck, hanya di memori.

use crate::ai::domain::modes::Permissions;
use crate::ai::domain::reply::Reply;
use std::collections::HashMap;
use std::sync::Mutex;

pub struct Pending {
    pub request_id: String,
    pub reply: Reply,
    /// Izin saat balasan dibuat; pengaturan mode yang berubah sesudahnya tidak memperluasnya.
    pub perms: Permissions,
}

#[derive(Default)]
pub struct PendingStore(pub Mutex<HashMap<String, Pending>>);

impl PendingStore {
    /// Simpan balasan untuk deck; menimpa yang lama.
    pub fn put(&self, deck_id: &str, pending: Pending) {
        self.0.lock().unwrap().insert(deck_id.to_string(), pending);
    }

    /// Ambil (dan hapus) hanya bila request cocok.
    pub fn take(&self, deck_id: &str, request_id: &str) -> Option<Pending> {
        let mut map = self.0.lock().unwrap();
        if map.get(deck_id).is_some_and(|p| p.request_id == request_id) {
            map.remove(deck_id)
        } else {
            None
        }
    }
}
