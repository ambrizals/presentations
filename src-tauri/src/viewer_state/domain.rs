//! Rules for merging a key into a deck's persistent viewer state.

use crate::shared::error::{AppError, AppResult};
use serde_json::{Map, Value};

/// Batas ukuran state per presentasi (konten HTML tak tepercaya).
pub const MAX_BYTES: usize = 1_000_000;

/// Set satu key pada objek state; hasilnya objek baru atau error bila tidak valid/terlalu besar.
pub fn set_key(state: Value, key: &str, value: Value) -> AppResult<Value> {
    if key.is_empty() || key.len() > 200 {
        return Err(AppError::new("state.invalid_key"));
    }
    let mut obj = match state {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    obj.insert(key.to_string(), value);
    let out = Value::Object(obj);
    if out.to_string().len() > MAX_BYTES {
        return Err(AppError::new("state.too_large"));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sets_and_overwrites_keys() {
        let s = set_key(json!({}), "a", json!(1)).unwrap();
        let s = set_key(s, "b", json!({"x": true})).unwrap();
        let s = set_key(s, "a", json!(2)).unwrap();
        assert_eq!(s, json!({"a": 2, "b": {"x": true}}));
    }

    #[test]
    fn non_object_state_is_replaced() {
        assert_eq!(set_key(json!(null), "k", json!("v")).unwrap(), json!({"k": "v"}));
    }

    #[test]
    fn rejects_bad_key_and_oversize() {
        assert!(set_key(json!({}), "", json!(1)).is_err());
        assert!(set_key(json!({}), &"k".repeat(201), json!(1)).is_err());
        let big = "x".repeat(MAX_BYTES + 1);
        assert!(set_key(json!({}), "k", json!(big)).is_err());
    }
}
