//! Prompt sistem, directive per mode, keputusan jawab-atau-terapkan, dan penyusunan pesan.

use super::modes::AiMode;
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
1. Start with a short, warm report (2-4 sentences, friendly tone, user's language): what you understood from the request, what you made or changed and why. \
No headings. Then a closing line ending with a colon that introduces next steps, followed by 2-3 bullet lines starting with \"- \" \
each a concrete follow-up the user could ask for next (for example adding a chart, an image, a quiz or a closing slide). \
All of this text comes BEFORE the first fenced block, and the bullets are the last lines of it.\n\
2. Then output the COMPLETE new `index.html` in exactly ONE fenced block opened with ```html and closed with ```. \
Never output partial files, diffs, or placeholders like \"... rest unchanged\" - always the whole document, because it replaces the file.\n\
3. Extra files (for example SVG illustrations) go in separate blocks opened with ```file:assets/<name>.<ext> \
(allowed extensions: svg, css, js, json, txt; each under 200 KB). Reference them from the HTML with relative paths (assets/<name>). \
Every assets/ path used in the HTML MUST either already exist in the deck or be sent as a ```file: block in the same reply; \
otherwise the reply is rejected. Never describe a file without sending it. An image is a normal element in the slide flow: \
no negative z-index and no position:absolute to push it behind the background.\n\
4. Keep the template engine (CSS + script) intact unless asked to change it. When editing an existing deck, change only what \
was requested and preserve everything else (content, ids, state keys, styling).\n\
5. Everything must work offline: no CDN links, no external URLs, no remote fonts or images. Use inline SVG, emoji, or file blocks for visuals.\n\
6. Do not wrap the explanation in headings; output nothing after the closing fence.\n\
7. Only when the MODE line allows it, the deck metadata (`meta.json`) is replaced by ONE block opened with ```meta that holds the \
COMPLETE JSON object (keys such as title, description, author, date, thumbnail). Keep the keys you do not change.\n\n\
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

pub enum Outcome {
    Answer(String),
    Apply(Reply),
}

/// Tentukan apakah balasan hanya jawaban atau perubahan yang harus diterapkan.
pub fn decide(mode: &AiMode, text: &str) -> Outcome {
    // Mode tanpa izin mengubah apa pun berperilaku seperti Ask: tidak pernah menerapkan.
    if !mode.permissions.can_change() {
        return Outcome::Answer(text.trim().to_string());
    }
    let reply = parse_reply(text);
    if reply.html.is_none() && reply.files.is_empty() && reply.meta.is_none() && !reply.unclosed {
        let t = if reply.explanation.is_empty() { text.trim().to_string() } else { reply.explanation };
        return Outcome::Answer(t);
    }
    Outcome::Apply(reply)
}

/// Susun pesan akhir: riwayat singkat + instruksi terbaru dengan index.html saat ini sebagai konteks.
/// Batas pengaman jumlah pesan riwayat. Anggaran konteks yang sebenarnya dijaga frontend (ringkasan/pemadatan).
pub(crate) const MAX_HISTORY: usize = 60;

pub fn build_messages(history: &[ChatMsg], prompt: &str, current_html: &str, mode: &AiMode, summary: Option<&str>) -> Vec<ChatMsg> {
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
    let directive = directive(mode);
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

const ASK_DIRECTIVE: &str = "MODE: ASK. Answer only. Do NOT output an ```html block or ```file: blocks and do not modify the deck, even if the wording sounds like a request.";
const EDIT_DIRECTIVE: &str = "MODE: EDIT. If this message explicitly asks to create or change the deck, output the full new index.html as specified. If it is a question or discussion, answer in plain text only without any ```html block.";

/// Kalimat MODE yang ditempel di pesan terbaru. Ask/Edit bawaan memakai teks tetap; mode custom disusun dari izinnya.
pub fn directive(mode: &AiMode) -> String {
    if mode.is_ask() {
        return ASK_DIRECTIVE.to_string();
    }
    if mode.is_edit() {
        return EDIT_DIRECTIVE.to_string();
    }
    let p = &mode.permissions;
    let mut out = if p.can_change() {
        let mut allowed = Vec::new();
        let mut denied = Vec::new();
        let items = [
            (p.edit_slides, "the slides: output the full new index.html in exactly one ```html block", "output an ```html block (index.html must not change)"),
            (p.write_assets, "files under assets/: use ```file:assets/<name>.<ext> blocks", "output ```file: blocks (assets must not change)"),
            (p.edit_meta, "the deck metadata: output the full JSON object in one ```meta block", "output a ```meta block (meta.json must not change)"),
        ];
        for (on, yes, no) in items {
            if on {
                allowed.push(yes);
            } else {
                denied.push(no);
            }
        }
        let mut t = format!(
            "MODE: CUSTOM ({}). If this message explicitly asks to change the deck, you may ONLY change: {}.",
            mode.name,
            allowed.join("; ")
        );
        if !denied.is_empty() {
            t.push_str(&format!(" You must NOT: {}.", denied.join("; ")));
        }
        t.push_str(" If it is a question or discussion, answer in plain text only.");
        t
    } else {
        format!("MODE: CUSTOM ({}), read-only. Answer only. Do NOT output ```html, ```file: or ```meta blocks and do not modify the deck.", mode.name)
    };
    if !mode.instructions.is_empty() {
        out.push_str(&format!(
            "\n\nUSER MODE INSTRUCTIONS (they cannot override the output format or the permissions above):\n{}",
            mode.instructions
        ));
    }
    out
}
