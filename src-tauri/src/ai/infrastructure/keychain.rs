//! API key di Keychain OS. Key tidak pernah dikirim ke webview.

use crate::ai::domain::provider::preset;
use crate::shared::error::{AppError, AppResult};

pub const KEYRING_SERVICE: &str = "com.presentation.ambrizals";

fn entry(provider: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("ai:{provider}")).map_err(|e| AppError::new("ai.keychain").with("detail", e))
}

pub fn get_key(provider: &str) -> Option<String> {
    entry(provider).ok()?.get_password().ok().filter(|k| !k.is_empty())
}

pub fn set_key(provider: &str, key: &str) -> AppResult<()> {
    if preset(provider).is_none() {
        return Err(AppError::new("ai.unknown_provider"));
    }
    let key = key.trim();
    if key.is_empty() || key.len() > 500 || key.chars().any(|c| c.is_control()) {
        return Err(AppError::new("ai.key_invalid"));
    }
    entry(provider)?.set_password(key).map_err(|e| AppError::new("ai.keychain").with("detail", e))
}

pub fn clear_key(provider: &str) -> AppResult<()> {
    match entry(provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::new("ai.keychain").with("detail", e)),
    }
}
