//! The starter deck template and its localization (pure text rules, no IO).

pub const TEMPLATE_HTML: &str = include_str!("../../../../template/index.html");
pub const TEMPLATE_META: &str = include_str!("../../../../template/meta.json");
/// Terjemahan teks placeholder template: `{ "<bahasa>": { "<teks Inggris di template>": "<teks terjemahan>" } }`.
pub const TEMPLATE_STRINGS: &str = include_str!("../../../../template/strings.json");

/// Pasangan (teks Inggris di template -> terjemahan) untuk `lang`. Bahasa Inggris/tak dikenal = kosong (tanpa penggantian).
pub(crate) fn placeholder_table(lang: &str) -> Vec<(String, String)> {
    let all: serde_json::Value = serde_json::from_str(TEMPLATE_STRINGS).unwrap_or_default();
    let mut list: Vec<(String, String)> = all
        .get(lang)
        .and_then(|m| m.as_object())
        .map(|m| m.iter().filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string()))).collect())
        .unwrap_or_default();
    list.sort_by(|a, b| b.0.len().cmp(&a.0.len())); // yang panjang dulu agar tidak saling menimpa
    list
}

pub(crate) fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Ganti placeholder di teks HTML template dengan terjemahan `lang` (hasil di-escape).
pub fn localize_html(html: &str, lang: &str) -> String {
    placeholder_table(lang).into_iter().fold(html.to_string(), |acc, (k, v)| acc.replace(&k, &escape_html(&v)))
}

pub(crate) fn localize_meta(lang: &str) -> serde_json::Value {
    let mut meta: serde_json::Value = serde_json::from_str(TEMPLATE_META).unwrap_or_else(|_| serde_json::json!({}));
    let table = placeholder_table(lang);
    if let Some(obj) = meta.as_object_mut() {
        for v in obj.values_mut() {
            if let Some(text) = v.as_str() {
                if let Some((_, tr)) = table.iter().find(|(k, _)| k == text) {
                    *v = serde_json::Value::String(tr.clone());
                }
            }
        }
    }
    meta
}


pub(crate) fn replace_title(html: &str, title: &str) -> String {
    let lower = html.to_ascii_lowercase();
    if let (Some(s), Some(e)) = (lower.find("<title>"), lower.find("</title>")) {
        if s + 7 <= e {
            return format!("{}{}{}", &html[..s + 7], title, &html[e..]);
        }
    }
    html.to_string()
}
