//! Galat yang dikirim ke frontend sebagai **kode + parameter** (bukan teks), supaya UI menerjemahkannya
//! ke bahasa aktif (`src/lib/errors.ts` -> `errors.<code>` di `src/i18n/locales/*/errors.json`).
//!
//! Aturan: setiap kode baru WAJIB punya terjemahan di kedua bahasa (dicek oleh `tests/errors-parity.test.ts`).
//! `params` hanya berisi data (nama berkas, angka, atau detail mentah dari sistem/penyedia), bukan kalimat.

use serde::ser::{Serialize, SerializeMap, Serializer};
use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub struct AppError {
    pub code: &'static str,
    pub params: Vec<(String, String)>,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: &'static str) -> Self {
        Self { code, params: Vec::new() }
    }

    pub fn with(mut self, key: &str, value: impl ToString) -> Self {
        self.params.push((key.to_string(), value.to_string()));
        self
    }

    /// Galat sistem (berkas, store, jaringan): `detail` adalah teks mentah dari sistem dan tidak diterjemahkan.
    pub fn io(e: impl fmt::Display) -> Self {
        Self::new("io.error").with("detail", e)
    }

    #[cfg(test)]
    pub fn param(&self, key: &str) -> Option<&str> {
        self.params.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
    }
}

/// Bentuk di sisi frontend: `{ "code": "deck.not_found", "params": { "path": "..." } }`.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        struct Params<'a>(&'a [(String, String)]);
        impl Serialize for Params<'_> {
            fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                let mut map = s.serialize_map(Some(self.0.len()))?;
                for (k, v) in self.0 {
                    map.serialize_entry(k, v)?;
                }
                map.end()
            }
        }
        let mut map = serializer.serialize_map(Some(2))?;
        map.serialize_entry("code", self.code)?;
        map.serialize_entry("params", &Params(&self.params))?;
        map.end()
    }
}

/// Hanya untuk log dan tes (bukan untuk pengguna): `deck.not_found (path=...)`.
impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.code)?;
        if !self.params.is_empty() {
            let list: Vec<String> = self.params.iter().map(|(k, v)| format!("{k}={v}")).collect();
            write!(f, " ({})", list.join(", "))?;
        }
        Ok(())
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        Self::io(e)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_code_and_params_object() {
        let e = AppError::new("deck.asset_rejected").with("path", "../x.svg");
        assert_eq!(serde_json::to_value(&e).unwrap(), serde_json::json!({"code": "deck.asset_rejected", "params": {"path": "../x.svg"}}));
        assert_eq!(serde_json::to_value(AppError::new("deck.not_found")).unwrap(), serde_json::json!({"code": "deck.not_found", "params": {}}));
    }

    #[test]
    fn params_are_stringified_and_readable() {
        let e = AppError::new("media.too_large").with("max_mb", 50).with("name", "a.png");
        assert_eq!(e.param("max_mb"), Some("50"));
        assert_eq!(e.param("missing"), None);
        assert_eq!(e.to_string(), "media.too_large (max_mb=50, name=a.png)");
    }

    #[test]
    fn io_errors_keep_the_raw_detail() {
        let e: AppError = std::io::Error::new(std::io::ErrorKind::NotFound, "no such file").into();
        assert_eq!(e.code, "io.error");
        assert_eq!(e.param("detail"), Some("no such file"));
    }
}
