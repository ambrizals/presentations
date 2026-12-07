//! Use case: satu giliran chat. Baca deck, stream jawaban model, lalu terapkan (atau tahan untuk ditinjau) sesuai izin mode.
//!
//! Urutan yang dijaga: daftarkan pekerjaan lebih dulu (Stop selama persiapan tetap berefek), baca deck,
//! muat pengaturan, stream, hapus pendaftaran, baru kirim `Done` tepat satu kali.

use super::apply_reply::apply_reply;
use crate::ai::domain::modes::{AiMode, resolve};
use crate::ai::domain::prompt::{ChatMsg, Outcome, build_messages, decide, system_prompt};
use crate::ai::domain::provider::AiSettings;
use crate::ai::domain::reply::validate_reply;
use crate::ai::infrastructure::jobs::AiJobs;
use crate::ai::infrastructure::pending::{Pending, PendingStore};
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
    /// `applied=false` dengan `html`/`assets`/`meta` terisi = balasan ditahan menunggu peninjauan user.
    Done { explanation: String, html: Option<String>, assets: Vec<String>, meta: Option<String>, applied: bool, error: Option<AppError> },
}

pub struct GenerateRequest {
    pub id: String,
    pub request_id: String,
    pub history: Vec<ChatMsg>,
    pub prompt: String,
    /// Id mode; izinnya di-resolve di sini, bukan dikirim webview.
    pub mode: String,
    pub summary: Option<String>,
    pub lang: Option<String>,
}

pub async fn generate_reply(
    decks: &Decks,
    jobs: &AiJobs,
    pending: &PendingStore,
    load_settings: impl FnOnce() -> AiSettings,
    load_modes: impl FnOnce() -> Vec<AiMode>,
    req: GenerateRequest,
    emit: impl Fn(AiEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    let GenerateRequest { id, request_id, history, prompt, mode, summary, lang } = req;
    let mode = resolve(&load_modes(), &mode)?;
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
    let messages = build_messages(&history, &prompt, &current.html, &mode, summary.as_deref());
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

    let done = |explanation: String, html: Option<String>, assets: Vec<String>, meta: Option<String>, applied: bool, error: Option<AppError>| {
        emit(AiEvent::Done { explanation, html, assets, meta, applied, error });
    };
    let fail = |explanation: String, e: AppError| done(explanation, None, vec![], None, false, Some(e));
    match outcome {
        Err(_aborted) => fail(String::new(), AppError::new("ai.cancelled")),
        Ok(Err(e)) => fail(String::new(), e),
        Ok(Ok((text, stop))) => match decide(&mode, &text) {
            // Pertanyaan/diskusi atau mode tanpa izin: hanya jawaban, file tidak disentuh.
            Outcome::Answer(answer) => done(answer, None, vec![], None, false, None),
            Outcome::Apply(reply) => {
                let explanation = reply.explanation.clone();
                let perms = mode.permissions;
                if perms.review_first {
                    // Validasi sekarang agar user tidak meninjau sesuatu yang pasti ditolak; tulis nanti saat disetujui.
                    match validate_reply(&reply, stop.as_deref(), &perms) {
                        Ok(meta) => {
                            let html = reply.html.clone();
                            let assets = reply.files.iter().map(|f| f.path.clone()).collect();
                            pending.put(&id, Pending { request_id: request_id.clone(), reply, perms });
                            done(explanation, html, assets, meta, false, None);
                        }
                        Err(e) => fail(explanation, e),
                    }
                } else {
                    match apply_reply(decks, &id, reply, stop.as_deref(), &perms) {
                        Ok(a) => done(explanation, a.html, a.assets, a.meta, true, None),
                        Err(e) => fail(explanation, e),
                    }
                }
            }
        },
    }
    Ok(())
}
