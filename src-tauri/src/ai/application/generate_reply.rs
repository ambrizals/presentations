//! Use case: satu giliran chat. Baca deck, stream jawaban model, lalu (mode Edit) terapkan perubahannya.
//!
//! Urutan yang dijaga: daftarkan pekerjaan lebih dulu (Stop selama persiapan tetap berefek), baca deck,
//! muat pengaturan, stream, hapus pendaftaran, baru kirim `Done` tepat satu kali.

use super::apply_reply::apply_reply;
use crate::ai::domain::prompt::{ChatMsg, Mode, Outcome, build_messages, decide, system_prompt};
use crate::ai::domain::provider::AiSettings;
use crate::ai::infrastructure::jobs::AiJobs;
use crate::ai::infrastructure::provider_client::stream_chat;
use crate::deck::application::files as deck_files;
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::{AppError, AppResult};
use std::sync::Arc;

/// Peristiwa yang dikirim ke frontend lewat channel.
#[derive(serde::Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AiEvent {
    Delta { text: String },
    Done { explanation: String, html: Option<String>, assets: Vec<String>, error: Option<AppError> },
}

pub struct GenerateRequest {
    pub id: String,
    pub request_id: String,
    pub history: Vec<ChatMsg>,
    pub prompt: String,
    pub mode: Mode,
    pub summary: Option<String>,
    pub lang: Option<String>,
}

pub async fn generate_reply(
    decks: &Decks,
    jobs: &AiJobs,
    load_settings: impl FnOnce() -> AiSettings,
    req: GenerateRequest,
    emit: impl Fn(AiEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    let GenerateRequest { id, request_id, history, prompt, mode, summary, lang } = req;
    // Daftar lebih dulu agar Stop yang masuk selama persiapan di bawah tetap membatalkan permintaan.
    let reg = jobs.register(&request_id);
    let current = match deck_files::read(decks, &id) {
        Ok(c) => c,
        Err(e) => {
            jobs.finish(&request_id);
            return Err(e);
        }
    };
    let settings = load_settings();
    let messages = build_messages(&history, &prompt, &current.html, mode, summary.as_deref());
    let system = system_prompt(lang.as_deref().unwrap_or("en"));

    let emit = Arc::new(emit);
    let ch = emit.clone();
    let work = futures_util::future::Abortable::new(
        async move {
            stream_chat(&settings, &system, &messages, |t| {
                ch(AiEvent::Delta { text: t.to_string() });
            })
            .await
        },
        reg,
    );
    let outcome = work.await;
    jobs.finish(&request_id);

    let done = |explanation: String, html: Option<String>, assets: Vec<String>, error: Option<AppError>| {
        emit(AiEvent::Done { explanation, html, assets, error });
    };
    match outcome {
        Err(_aborted) => done(String::new(), None, vec![], Some(AppError::new("ai.cancelled"))),
        Ok(Err(e)) => done(String::new(), None, vec![], Some(e)),
        Ok(Ok((text, stop))) => match decide(mode, &text) {
            // Pertanyaan/diskusi: hanya jawaban, file tidak disentuh.
            Outcome::Answer(answer) => done(answer, None, vec![], None),
            Outcome::Apply(reply) => {
                let explanation = reply.explanation.clone();
                match apply_reply(decks, &id, reply, stop.as_deref()) {
                    Ok(a) => done(explanation, Some(a.html), a.assets, None),
                    Err(e) => done(explanation, None, vec![], Some(e)),
                }
            }
        },
    }
    Ok(())
}
