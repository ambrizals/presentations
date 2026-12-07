//! Mode AI (Ask, Edit, dan mode buatan user) beserta izinnya. Murni: aturan dan validasi, tanpa I/O.
//!
//! Izin ditegakkan di Rust: webview hanya mengirim id mode, bukan izinnya.

use super::reply::Reply;
use crate::shared::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};

pub const ASK_ID: &str = "ask";
pub const EDIT_ID: &str = "edit";
pub const MAX_CUSTOM_MODES: usize = 12;
pub const MAX_ID: usize = 32;
pub const MAX_NAME: usize = 40;
pub const MAX_DESCRIPTION: usize = 160;
pub const MAX_INSTRUCTIONS: usize = 2000;

/// Apa yang boleh dilakukan AI pada satu giliran.
#[derive(Serialize, Deserialize, Clone, Copy, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Permissions {
    /// Boleh menulis `index.html`.
    pub edit_slides: bool,
    /// Boleh menulis file di `assets/`.
    pub write_assets: bool,
    /// Boleh mengganti `meta.json`.
    pub edit_meta: bool,
    /// Perubahan tidak langsung ditulis; user meninjau lalu menerapkan atau menolak.
    pub review_first: bool,
}

impl Permissions {
    /// Ada izin mengubah deck sama sekali? Jika tidak, mode berperilaku seperti Ask.
    pub fn can_change(&self) -> bool {
        self.edit_slides || self.write_assets || self.edit_meta
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct AiMode {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub permissions: Permissions,
    /// Instruksi tambahan dari user; masuk prompt tetapi tidak bisa melonggarkan format atau izin.
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub builtin: bool,
}

impl AiMode {
    pub fn ask() -> Self {
        Self { id: ASK_ID.into(), name: "Ask".into(), description: String::new(), permissions: Permissions::default(), instructions: String::new(), builtin: true }
    }

    pub fn edit() -> Self {
        Self {
            id: EDIT_ID.into(),
            name: "Edit".into(),
            description: String::new(),
            permissions: Permissions { edit_slides: true, write_assets: true, ..Permissions::default() },
            instructions: String::new(),
            builtin: true,
        }
    }

    pub fn is_ask(&self) -> bool {
        self.builtin && self.id == ASK_ID
    }

    pub fn is_edit(&self) -> bool {
        self.builtin && self.id == EDIT_ID
    }
}

/// Mode bawaan (selalu ada, tidak bisa diubah) diikuti mode custom.
pub fn all_modes(custom: &[AiMode]) -> Vec<AiMode> {
    let mut v = vec![AiMode::ask(), AiMode::edit()];
    v.extend(custom.iter().cloned());
    v
}

pub fn resolve(custom: &[AiMode], id: &str) -> AppResult<AiMode> {
    all_modes(custom).into_iter().find(|m| m.id == id).ok_or_else(|| AppError::new("ai.mode_unknown").with("id", id))
}

fn invalid(field: &str) -> AppError {
    AppError::new("ai.mode_invalid").with("field", field)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_ID && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Rapikan dan validasi daftar mode custom sebelum disimpan.
pub fn normalize_custom(list: Vec<AiMode>) -> AppResult<Vec<AiMode>> {
    if list.len() > MAX_CUSTOM_MODES {
        return Err(AppError::new("ai.too_many_modes"));
    }
    let mut out: Vec<AiMode> = Vec::with_capacity(list.len());
    for m in list {
        let id = m.id.trim().to_string();
        if !valid_id(&id) || id == ASK_ID || id == EDIT_ID || out.iter().any(|o| o.id == id) {
            return Err(invalid("id"));
        }
        let name = m.name.trim().to_string();
        if name.is_empty() || name.chars().count() > MAX_NAME {
            return Err(invalid("name"));
        }
        let description = m.description.trim().to_string();
        if description.chars().count() > MAX_DESCRIPTION {
            return Err(invalid("description"));
        }
        let instructions = m.instructions.trim().to_string();
        if instructions.chars().count() > MAX_INSTRUCTIONS {
            return Err(invalid("instructions"));
        }
        let mut permissions = m.permissions;
        permissions.review_first = permissions.review_first && permissions.can_change();
        out.push(AiMode { id, name, description, permissions, instructions, builtin: false });
    }
    Ok(out)
}

/// Tolak balasan yang memuat bagian di luar izin mode. Satu pelanggaran = tidak ada yang ditulis.
pub fn ensure_allowed(reply: &Reply, p: &Permissions) -> AppResult<()> {
    let deny = |what: &str| Err(AppError::new("ai.permission_denied").with("what", what));
    if reply.html.is_some() && !p.edit_slides {
        return deny("html");
    }
    if !reply.files.is_empty() && !p.write_assets {
        return deny("assets");
    }
    if reply.meta.is_some() && !p.edit_meta {
        return deny("meta");
    }
    Ok(())
}
