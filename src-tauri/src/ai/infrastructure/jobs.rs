//! Pekerjaan AI yang sedang berjalan, supaya bisa dibatalkan per request.

use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Default)]
pub struct AiJobs(pub Mutex<HashMap<String, futures_util::future::AbortHandle>>);

impl AiJobs {
    /// Daftarkan pekerjaan SEBELUM pekerjaan awal (baca deck, pengaturan) agar Stop yang datang lebih
    /// awal tetap berefek: pekerjaan yang dibungkus `Abortable` dengan registrasi ini langsung batal.
    pub fn register(&self, request_id: &str) -> futures_util::future::AbortRegistration {
        let (handle, reg) = futures_util::future::AbortHandle::new_pair();
        self.0.lock().unwrap().insert(request_id.to_string(), handle);
        reg
    }

    pub fn finish(&self, request_id: &str) {
        self.0.lock().unwrap().remove(request_id);
    }

    pub fn cancel(&self, request_id: &str) {
        if let Some(h) = self.0.lock().unwrap().remove(request_id) {
            h.abort();
        }
    }
}
