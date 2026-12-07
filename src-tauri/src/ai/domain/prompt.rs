//! Prompt sistem, mode Ask/Edit, keputusan jawab-atau-terapkan, dan penyusunan pesan.

use super::reply::{Reply, parse_reply};
use crate::deck::domain::template::TEMPLATE_HTML;
use serde::{Deserialize, Serialize};

const AUTHORING: &str = include_str!("../../../../template/AUTHORING.md");

// ---------------------------------------------------------------- prompt

/// Nama bahasa UI untuk petunjuk di system prompt.
fn language_name(code: &str) -> &'static str {
    match code {
        "id" => "Indonesian",
        _ => "English",
    }
}

pub fn system_prompt(lang: &str) -> String {
    let ui = language_name(lang);
    format!(
        "You are a presentation author inside a desktop app. You create and edit slide decks as a single self-contained \
HTML file (`index.html`) built on the template engine below. Reply in the same language the user writes in; \
if the user's language is unclear, use {ui} (the app interface language). Write slide text in the language of the request.\n\n\
# Decide the intent first\n\
- QUESTION, explanation, advice, review, or discussion about the deck (including \"what do you think\", \"how do I\", \"can you explain\") \
-> answer in plain text ONLY. Do NOT output an ```html block or ```file: blocks, and do not modify the deck. If you need to show code, \
use a fence that is not ```html or ```file:.\n\
- Vague or hypothetical wording (\"what if slide 2 were more colorful?\") is a question: say what you would change and ask the user to confirm. \
Do not change anything yet.\n\
- Only an explicit request to create or change the deck (\"make\", \"add\", \"change\", \"fix\", \"remove\", \"buat\", \"tambah\", \"ubah\", \"hapus\") is a CHANGE.\n\
The message you receive also carries a MODE line; obey it. In ASK mode never change the deck, whatever the wording.\n\n\
# Output format for a CHANGE (strict)\n\
1. Start with a SHORT explanation (1-4 sentences) of what you did.\n\
2. Then output the COMPLETE new `index.html` in exactly ONE fenced block opened with ```html and closed with ```. \
Never output partial files, diffs, or placeholders like \"... rest unchanged\" - always the whole document, because it replaces the file.\n\
3. Extra files (for example SVG illustrations) go in separate blocks opened with ```file:assets/<name>.<ext> \
(allowed extensions: svg, css, js, json, txt; each under 200 KB). Reference them from the HTML with relative paths (assets/<name>).\n\
4. Keep the template engine (CSS + script) intact unless asked to change it. When editing an existing deck, change only what \
was requested and preserve everything else (content, ids, state keys, styling).\n\
5. Everything must work offline: no CDN links, no external URLs, no remote fonts or images. Use inline SVG, emoji, or file blocks for visuals.\n\
6. Do not wrap the explanation in headings; output nothing after the closing fence.\n\n\
# Authoring guide (follow it)\n{AUTHORING}\n\n\
# Reference template (the engine you must keep)\n```html\n{template}\n```\n",
        template = TEMPLATE_HTML
    )
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatMsg {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Hanya menjawab; deck tidak pernah diubah.
    Ask,
    /// Boleh mengubah deck bila pesan memang meminta perubahan.
    Edit,
}

pub enum Outcome {
    Answer(String),
    Apply(Reply),
}

/// Tentukan apakah balasan hanya jawaban atau perubahan yang harus diterapkan.
pub fn decide(mode: Mode, text: &str) -> Outcome {
    if mode == Mode::Ask {
        return Outcome::Answer(text.trim().to_string());
    }
    let reply = parse_reply(text);
    if reply.html.is_none() && reply.files.is_empty() && !reply.unclosed {
        let t = if reply.explanation.is_empty() { text.trim().to_string() } else { reply.explanation };
        return Outcome::Answer(t);
    }
    Outcome::Apply(reply)
}

/// Susun pesan akhir: riwayat singkat + instruksi terbaru dengan index.html saat ini sebagai konteks.
/// Batas pengaman jumlah pesan riwayat. Anggaran konteks yang sebenarnya dijaga frontend (ringkasan/pemadatan).
pub(crate) const MAX_HISTORY: usize = 60;

pub fn build_messages(history: &[ChatMsg], prompt: &str, current_html: &str, mode: Mode, summary: Option<&str>) -> Vec<ChatMsg> {
    let mut msgs: Vec<ChatMsg> = history
        .iter()
        .filter(|m| (m.role == "user" || m.role == "assistant") && !m.content.trim().is_empty())
        .cloned()
        .collect();
    // Pengaman: batasi jumlah pesan, dan riwayat harus diawali pesan user.
    if msgs.len() > MAX_HISTORY {
        msgs = msgs.split_off(msgs.len() - MAX_HISTORY);
    }
    while msgs.first().is_some_and(|m| m.role != "user") {
        msgs.remove(0);
    }
    // Susunan peran harus bergantian dan berakhir di assistant sebelum pesan baru.
    let mut clean: Vec<ChatMsg> = Vec::new();
    for m in msgs {
        if clean.last().is_some_and(|l| l.role == m.role) {
            clean.pop();
        }
        clean.push(m);
    }
    if clean.last().is_some_and(|l| l.role == "user") {
        clean.pop();
    }
    let directive = match mode {
        Mode::Ask => "MODE: ASK. Answer only. Do NOT output an ```html block or ```file: blocks and do not modify the deck, even if the wording sounds like a request.",
        Mode::Edit => "MODE: EDIT. If this message explicitly asks to create or change the deck, output the full new index.html as specified. If it is a question or discussion, answer in plain text only without any ```html block.",
    };
    // Ringkasan percakapan lama ikut di pesan terbaru, sehingga susunan peran tidak terganggu.
    let earlier = match summary.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => format!("[Earlier conversation, condensed]\n{t}\n\n[Current request]\n"),
        None => String::new(),
    };
    clean.push(ChatMsg {
        role: "user".into(),
        content: format!("{earlier}{prompt}\n\n---\n{directive}\n\nCurrent index.html (reference):\n```html\n{current_html}\n```"),
    });
    clean
}
