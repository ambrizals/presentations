//! What a deck presents about itself (title, description, ...) and the pure rules to derive it.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Presentation {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    /// Path relatif terhadap folder presentasi (mis. "cover.png").
    pub thumbnail: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub(crate) struct Meta {
    pub title: Option<String>,
    pub description: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    pub thumbnail: Option<String>,
}

/// Ambil isi `<title>` dari HTML (case-insensitive), tanpa dependensi parser.
pub fn extract_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let open_end = lower[start..].find('>')? + start + 1;
    let close = lower[open_end..].find("</title>")? + open_end;
    let t = html[open_end..close].trim();
    if t.is_empty() { None } else { Some(t.to_string()) }
}

pub(crate) fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}
