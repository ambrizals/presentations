//! Penyedia AI (preset), jenis API dan pengaturan yang divalidasi. Murni: tanpa jaringan/keychain.

use crate::shared::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Anthropic,
    OpenAi,
}

#[derive(Serialize, Clone, Debug)]
pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub base_url: &'static str,
    pub model: &'static str,
    pub key_required: bool,
    /// Daftar bawaan bila `/models` tidak bisa diambil (mis. belum ada key).
    pub models: &'static [&'static str],
    #[serde(skip)]
    pub kind: Kind,
}

pub const PRESETS: [Preset; 6] = [
    Preset { id: "anthropic", label: "Anthropic (Claude)", base_url: "https://api.anthropic.com", model: "claude-sonnet-5-5", key_required: true, models: &["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], kind: Kind::Anthropic },
    Preset { id: "kilo", label: "Kilo Code", base_url: "https://api.kilo.ai/api/gateway", model: "kilo-auto/efficient", key_required: false, models: &["kilo-auto/free", "kilo-auto/efficient", "anthropic/claude-opus-5.5"], kind: Kind::OpenAi },
    Preset { id: "openai", label: "OpenAI", base_url: "https://api.openai.com/v1", model: "gpt-4.1", key_required: true, models: &["gpt-4.1", "gpt-4.1-mini"], kind: Kind::OpenAi },
    Preset { id: "openrouter", label: "OpenRouter", base_url: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-4.5", key_required: true, models: &["anthropic/claude-sonnet-4.5"], kind: Kind::OpenAi },
    Preset { id: "ollama", label: "Ollama (lokal)", base_url: "http://localhost:11434/v1", model: "llama3.1", key_required: false, models: &["llama3.1"], kind: Kind::OpenAi },
    Preset { id: "custom", label: "Kustom (OpenAI-compatible)", base_url: "", model: "", key_required: false, models: &[], kind: Kind::OpenAi },
];

pub fn preset(id: &str) -> Option<&'static Preset> {
    PRESETS.iter().find(|p| p.id == id)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AiSettings {
    pub provider: String,
    pub base_url: String,
    pub model: String,
}

impl Default for AiSettings {
    fn default() -> Self {
        let p = &PRESETS[0];
        AiSettings { provider: p.id.into(), base_url: p.base_url.into(), model: p.model.into() }
    }
}

impl AiSettings {
    /// Validasi dan rapikan; mengisi base URL kosong dari preset.
    pub fn normalized(mut self) -> AppResult<Self> {
        let p = preset(&self.provider).ok_or_else(|| AppError::new("ai.unknown_provider"))?;
        self.base_url = self.base_url.trim().trim_end_matches('/').to_string();
        if self.base_url.is_empty() {
            self.base_url = p.base_url.to_string();
        }
        if self.base_url.is_empty() {
            return Err(AppError::new("ai.base_url_required"));
        }
        let url = url::Url::parse(&self.base_url).map_err(|_| AppError::new("ai.base_url_invalid"))?;
        if !matches!(url.scheme(), "http" | "https") {
            return Err(AppError::new("ai.base_url_scheme"));
        }
        self.model = self.model.trim().to_string();
        if self.model.is_empty() {
            self.model = p.model.to_string();
        }
        if self.model.is_empty() {
            return Err(AppError::new("ai.model_required"));
        }
        Ok(self)
    }

    pub(crate) fn kind(&self) -> Kind {
        preset(&self.provider).map(|p| p.kind).unwrap_or(Kind::OpenAi)
    }

    pub(crate) fn url(&self, path: &str) -> String {
        let mut base = self.base_url.trim_end_matches('/').to_string();
        // Anthropic: path sudah memuat /v1.
        if self.kind() == Kind::Anthropic {
            if let Some(b) = base.strip_suffix("/v1") {
                base = b.to_string();
            }
            format!("{base}/v1{path}")
        } else {
            format!("{base}{path}")
        }
    }
}

/// Hasil uji koneksi yang berhasil; kalimatnya dirangkai di frontend (diterjemahkan).
#[derive(serde::Serialize)]
pub struct Connection {
    pub base_url: String,
    pub model: String,
}
