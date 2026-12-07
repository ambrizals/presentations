//! Perintah Tauri untuk AI. Hanya menerjemahkan argumen IPC ke use case di `application`.

use super::application::generate_reply::{AiEvent, GenerateRequest, generate_reply};
use super::application::apply_reply::{Applied, apply_pending, discard_pending};
use super::application::modes as modes_uc;
use super::application::settings::{AiSettingsView, get_view, save};
use super::application::{compact as compact_uc};
use super::domain::modes::AiMode;
use super::domain::prompt::ChatMsg;
use super::domain::provider::{AiSettings, Connection, PRESETS, Preset};
use super::infrastructure::jobs::AiJobs;
use super::infrastructure::pending::PendingStore;
use super::infrastructure::{keychain, modes_store, provider_client, settings_store};
use crate::library::infrastructure::decks_registry::Decks;
use crate::shared::error::AppResult;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

#[tauri::command]
pub fn ai_presets() -> Vec<Preset> {
    PRESETS.to_vec()
}

#[tauri::command]
pub fn ai_get_settings(app: AppHandle) -> AiSettingsView {
    get_view(&app)
}

#[tauri::command]
pub fn ai_has_key(provider: String) -> bool {
    keychain::get_key(&provider).is_some()
}

#[tauri::command]
pub fn ai_set_settings(app: AppHandle, settings: AiSettings) -> AppResult<AiSettings> {
    save(&app, settings)
}

#[tauri::command]
pub fn ai_set_key(provider: String, key: String) -> AppResult<()> {
    keychain::set_key(&provider, &key)
}

#[tauri::command]
pub fn ai_clear_key(provider: String) -> AppResult<()> {
    keychain::clear_key(&provider)
}

#[tauri::command]
pub async fn ai_test(settings: AiSettings) -> AppResult<Connection> {
    provider_client::test_connection(&settings.normalized()?).await
}

#[tauri::command]
pub async fn ai_list_models(settings: AiSettings) -> AppResult<Vec<String>> {
    provider_client::list_models(&settings.normalized()?).await
}

#[tauri::command]
pub async fn ai_generate(
    app: AppHandle,
    decks: State<'_, Decks>,
    jobs: State<'_, AiJobs>,
    pending: State<'_, PendingStore>,
    id: String,
    request_id: String,
    history: Vec<ChatMsg>,
    prompt: String,
    mode: String,
    summary: Option<String>,
    lang: Option<String>,
    on_event: Channel<AiEvent>,
) -> AppResult<()> {
    let req = GenerateRequest { id, request_id, history, prompt, mode, summary, lang };
    generate_reply(&decks, &jobs, &pending, || settings_store::load(&app), || modes_store::load(&app), req, move |e| {
        let _ = on_event.send(e);
    })
    .await
}

/// Ringkas percakapan lama (kumulatif dengan ringkasan sebelumnya) untuk memadatkan konteks.
#[tauri::command]
pub async fn ai_compact(app: AppHandle, summary: Option<String>, messages: Vec<ChatMsg>) -> AppResult<String> {
    let settings = settings_store::load(&app);
    compact_uc::compact(&settings, summary.as_deref(), &messages).await
}

#[tauri::command]
pub fn ai_cancel(jobs: State<AiJobs>, request_id: String) {
    jobs.cancel(&request_id);
}

/// Mode AI: Ask dan Edit bawaan diikuti mode custom.
#[tauri::command]
pub fn ai_modes_get(app: AppHandle) -> Vec<AiMode> {
    modes_uc::list(&app)
}

/// Simpan mode custom (divalidasi) dan kembalikan daftar lengkap.
#[tauri::command]
pub fn ai_modes_set(app: AppHandle, custom: Vec<AiMode>) -> AppResult<Vec<AiMode>> {
    modes_uc::save_custom(&app, custom)
}

/// Terapkan balasan yang ditahan untuk ditinjau (izin `review_first`).
#[tauri::command]
pub fn ai_apply_pending(decks: State<Decks>, pending: State<PendingStore>, id: String, request_id: String) -> AppResult<Applied> {
    apply_pending(&decks, &pending, &id, &request_id)
}

/// Tolak balasan yang ditahan; tidak ada yang ditulis.
#[tauri::command]
pub fn ai_discard_pending(pending: State<PendingStore>, id: String, request_id: String) {
    discard_pending(&pending, &id, &request_id);
}
