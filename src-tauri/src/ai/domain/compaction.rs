//! Pemadatan konteks: prompt dan susunan pesan untuk meringkas percakapan lama.

use super::prompt::ChatMsg;

pub(crate) const COMPACT_MSG_CHARS: usize = 4000;

pub fn compact_system() -> &'static str {
    "You condense a conversation between a user and an AI assistant that authors HTML slide decks. \
Write a compact memory the assistant can rely on in later turns, as a short bullet list.\n\
Include: the user's goals and audience; decisions and style preferences; what was already created or changed in the deck \
(slides, themes, assets) at a high level; open requests and constraints.\n\
Exclude: greetings, apologies, code, and full HTML. When a previous summary is given, fold the new turns into it \
and keep it consistent (it replaces the old one).\n\
Use at most about 250 words, in the same language the conversation uses. Output only the summary."
}

fn clip(text: &str, max: usize) -> String {
    let t = text.trim();
    if t.chars().count() <= max {
        return t.to_string();
    }
    let head: String = t.chars().take(max).collect();
    format!("{head} [...]")
}

/// Satu pesan user berisi transkrip yang akan diringkas (plus ringkasan lama bila ada).
pub fn compact_messages(prev: Option<&str>, msgs: &[ChatMsg]) -> Vec<ChatMsg> {
    let mut body = String::new();
    if let Some(p) = prev.map(str::trim).filter(|p| !p.is_empty()) {
        body.push_str(&format!("Previous summary:\n{p}\n\n"));
    }
    body.push_str("Conversation turns to fold in:\n");
    for m in msgs.iter().filter(|m| (m.role == "user" || m.role == "assistant") && !m.content.trim().is_empty()) {
        body.push_str(&format!("\n[{}]\n{}\n", m.role, clip(&m.content, COMPACT_MSG_CHARS)));
    }
    vec![ChatMsg { role: "user".into(), content: body }]
}
