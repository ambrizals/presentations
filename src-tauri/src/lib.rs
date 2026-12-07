mod ai;
mod error;
mod deck;
mod library;
mod protocol;
mod recent;
mod state;
mod watcher;

use error::{AppError, AppResult};
use recent::{Decks, RecentEntry, RecentItem};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = "settings.json";
/// Model lama (satu folder library). Hanya dibaca sekali untuk migrasi ke riwayat, lalu dihapus.
const KEY_LEGACY_LIBRARY: &str = "library_path";
const KEY_RECENT: &str = "recent_decks";
const STATE_FILE: &str = "state.json";
const KEY_AI: &str = "ai";
const KEY_LANGUAGE: &str = "language";
/// Bahasa UI yang didukung; harus sama dengan `src/i18n/locales/index.ts`.
const LANGUAGES: [&str; 2] = ["en", "id"];

fn valid_language(code: &str) -> bool {
    LANGUAGES.contains(&code)
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ------------------------------------------------------------ riwayat deck

fn load_recent(app: &AppHandle) -> Vec<RecentEntry> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY_RECENT))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

fn save_recent(app: &AppHandle, list: &[RecentEntry]) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_RECENT, serde_json::to_value(list).map_err(AppError::io)?);
    store.save().map_err(AppError::io)
}

/// Deck yang baru dibuka/dibuat: `id` untuk route dan `title` untuk tampilan.
#[derive(serde::Serialize)]
struct OpenedDeck {
    id: String,
    title: String,
}

/// Daftarkan folder, catat di riwayat (paling atas), dan kembalikan id-nya.
fn open_deck_at(app: &AppHandle, decks: &Decks, path: &Path) -> AppResult<OpenedDeck> {
    let (id, real) = decks.register(path)?;
    let mut list = load_recent(app);
    recent::touch(&mut list, RecentEntry { id: id.clone(), path: real.to_string_lossy().into_owned(), last_opened_ms: now_ms() });
    save_recent(app, &list)?;
    let title = library::read_presentation(&real).map(|p| p.title).unwrap_or_else(|| id.clone());
    Ok(OpenedDeck { id, title })
}

/// Buka folder yang berisi `index.html` dari lokasi mana pun.
#[tauri::command]
fn deck_open(app: AppHandle, decks: State<Decks>, path: String) -> AppResult<OpenedDeck> {
    open_deck_at(&app, &decks, Path::new(&path))
}

/// Riwayat deck (terbaru dulu) dengan metadata terkini; folder yang sudah hilang bertanda `missing`.
#[tauri::command]
fn recent_list(app: AppHandle) -> Vec<RecentItem> {
    load_recent(&app).iter().map(recent::describe).collect()
}

/// Hapus dari riwayat (folder di disk tidak disentuh) beserta state viewer-nya.
#[tauri::command]
fn recent_remove(app: AppHandle, decks: State<Decks>, id: String) -> AppResult<()> {
    let mut list = load_recent(&app);
    if !recent::remove(&mut list, &id) {
        return Err(AppError::new("recent.not_found"));
    }
    save_recent(&app, &list)?;
    decks.forget(&id);
    if let Ok(store) = app.store(STATE_FILE) {
        store.delete(&id);
        let _ = store.save();
    }
    Ok(())
}

/// Pindahkan library lama ke riwayat sekali saja (dan state viewer-nya ke id baru).
fn migrate_legacy_library(app: &AppHandle) -> AppResult<()> {
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    let Some(root) = store.get(KEY_LEGACY_LIBRARY).and_then(|v| v.as_str().map(PathBuf::from)) else {
        return Ok(());
    };
    let mut list = load_recent(app);
    let moved = recent::migrate_library(&root, &mut list, now_ms());
    save_recent(app, &list)?;
    if let Ok(state) = app.store(STATE_FILE) {
        for (old, new) in moved {
            if let Some(v) = state.get(&old) {
                if state.get(&new).is_none() {
                    state.set(new, v);
                }
                state.delete(&old);
            }
        }
        let _ = state.save();
    }
    store.delete(KEY_LEGACY_LIBRARY);
    store.save().map_err(AppError::io)
}

#[tauri::command]
fn state_load(app: AppHandle, id: String) -> AppResult<serde_json::Value> {
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    Ok(store.get(&id).unwrap_or_else(|| serde_json::json!({})))
}

#[tauri::command]
fn state_set(app: AppHandle, id: String, key: String, value: serde_json::Value) -> AppResult<()> {
    if id.is_empty() || id.len() > 255 {
        return Err(AppError::new("deck.invalid_id"));
    }
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    let current = store.get(&id).unwrap_or_else(|| serde_json::json!({}));
    store.set(id, state::set_key(current, &key, value)?);
    store.save().map_err(AppError::io)
}

#[tauri::command]
fn state_reset(app: AppHandle, id: String) -> AppResult<()> {
    let store = app.store(STATE_FILE).map_err(AppError::io)?;
    store.delete(&id);
    store.save().map_err(AppError::io)
}

/// Buat deck baru di folder `parent` (dipilih pengguna) dan langsung buka.
#[tauri::command]
fn deck_create(app: AppHandle, decks: State<Decks>, parent: String, title: String, lang: Option<String>) -> AppResult<OpenedDeck> {
    let dir = deck::create(Path::new(&parent), &title, lang.as_deref().unwrap_or("en"))?;
    open_deck_at(&app, &decks, &dir)
}

#[tauri::command]
fn deck_read(decks: State<Decks>, id: String) -> AppResult<deck::DeckData> {
    deck::read(&decks, &id)
}

#[tauri::command]
fn deck_write(decks: State<Decks>, id: String, html: String, source: String) -> AppResult<()> {
    deck::write(&decks, &id, &html, &source)
}

/// Draft `index.html` di memori untuk deck dengan auto save mati (tidak menulis disk).
#[tauri::command]
fn deck_draft_set(decks: State<Decks>, id: String, html: String) -> AppResult<()> {
    deck::draft_set(&decks, &id, &html)
}

#[tauri::command]
fn deck_draft_clear(decks: State<Decks>, id: String) {
    decks.clear_draft(&id);
}

#[tauri::command]
fn deck_write_assets(decks: State<Decks>, id: String, files: Vec<deck::AssetFile>) -> AppResult<Vec<String>> {
    deck::write_assets(&decks, &id, &files)
}

#[tauri::command]
fn deck_history(decks: State<Decks>, id: String) -> AppResult<Vec<deck::Snapshot>> {
    deck::history(&decks, &id)
}

#[tauri::command]
fn deck_restore(decks: State<Decks>, id: String, name: String) -> AppResult<String> {
    deck::restore(&decks, &id, &name)
}

#[tauri::command]
fn deck_update_meta(decks: State<Decks>, id: String, meta: String) -> AppResult<()> {
    deck::update_meta(&decks, &id, &meta)
}

#[tauri::command]
fn deck_import_asset(decks: State<Decks>, id: String, path: String) -> AppResult<String> {
    deck::import_asset(&decks, &id, Path::new(&path))
}

#[tauri::command]
fn chat_load(decks: State<Decks>, id: String) -> AppResult<Option<String>> {
    deck::chat_load(&decks, &id)
}

#[tauri::command]
fn chat_retire_legacy(decks: State<Decks>, id: String) -> AppResult<()> {
    deck::chat_retire_legacy(&decks, &id)
}

#[tauri::command]
fn thread_index_load(decks: State<Decks>, id: String) -> AppResult<Option<String>> {
    deck::thread_index_load(&decks, &id)
}

#[tauri::command]
fn thread_index_save(decks: State<Decks>, id: String, json: String) -> AppResult<()> {
    deck::thread_index_save(&decks, &id, &json)
}

#[tauri::command]
fn thread_load(decks: State<Decks>, id: String, tid: String) -> AppResult<Option<String>> {
    deck::thread_load(&decks, &id, &tid)
}

#[tauri::command]
fn thread_save(decks: State<Decks>, id: String, tid: String, json: String) -> AppResult<()> {
    deck::thread_save(&decks, &id, &tid, &json)
}

#[tauri::command]
fn thread_delete(decks: State<Decks>, id: String, tid: String) -> AppResult<()> {
    deck::thread_delete(&decks, &id, &tid)
}

#[tauri::command]
fn watch_deck(app: AppHandle, decks: State<Decks>, watcher: State<watcher::WatcherState>, id: String) -> AppResult<()> {
    let dir = deck::deck_dir(&decks, &id)?;
    watcher.watch(app, id, dir)
}

#[tauri::command]
fn unwatch_deck(watcher: State<watcher::WatcherState>) {
    watcher.stop();
}

// ------------------------------------------------------------------ AI

fn load_ai_settings(app: &AppHandle) -> ai::AiSettings {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY_AI))
        .and_then(|v| serde_json::from_value::<ai::AiSettings>(v).ok())
        .and_then(|s| s.normalized().ok())
        .unwrap_or_default()
}

#[derive(serde::Serialize)]
struct AiSettingsView {
    #[serde(flatten)]
    settings: ai::AiSettings,
    has_key: bool,
}

/// Bahasa UI tersimpan (`None` bila belum pernah dipilih; frontend lalu mendeteksi bahasa sistem).
#[tauri::command]
fn app_get_language(app: AppHandle) -> Option<String> {
    let store = app.store(STORE_FILE).ok()?;
    store.get(KEY_LANGUAGE).and_then(|v| v.as_str().map(String::from)).filter(|c| valid_language(c))
}

#[tauri::command]
fn app_set_language(app: AppHandle, language: String) -> AppResult<()> {
    if !valid_language(&language) {
        return Err(AppError::new("app.unsupported_language").with("language", &language));
    }
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_LANGUAGE, language);
    store.save().map_err(AppError::io)
}

#[tauri::command]
fn ai_presets() -> Vec<ai::Preset> {
    ai::PRESETS.to_vec()
}

#[tauri::command]
fn ai_get_settings(app: AppHandle) -> AiSettingsView {
    let settings = load_ai_settings(&app);
    let has_key = ai::get_key(&settings.provider).is_some();
    AiSettingsView { settings, has_key }
}

#[tauri::command]
fn ai_has_key(provider: String) -> bool {
    ai::get_key(&provider).is_some()
}

#[tauri::command]
fn ai_set_settings(app: AppHandle, settings: ai::AiSettings) -> AppResult<ai::AiSettings> {
    let settings = settings.normalized()?;
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_AI, serde_json::to_value(&settings).map_err(AppError::io)?);
    store.save().map_err(AppError::io)?;
    Ok(settings)
}

#[tauri::command]
fn ai_set_key(provider: String, key: String) -> AppResult<()> {
    ai::set_key(&provider, &key)
}

#[tauri::command]
fn ai_clear_key(provider: String) -> AppResult<()> {
    ai::clear_key(&provider)
}

#[tauri::command]
async fn ai_test(settings: ai::AiSettings) -> AppResult<ai::Connection> {
    ai::test_connection(&settings.normalized()?).await
}

#[tauri::command]
async fn ai_list_models(settings: ai::AiSettings) -> AppResult<Vec<String>> {
    ai::list_models(&settings.normalized()?).await
}

#[derive(serde::Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
enum AiEvent {
    Delta { text: String },
    Done { explanation: String, html: Option<String>, assets: Vec<String>, error: Option<AppError> },
}

#[tauri::command]
async fn ai_generate(
    app: AppHandle,
    decks: State<'_, Decks>,
    jobs: State<'_, ai::AiJobs>,
    id: String,
    request_id: String,
    history: Vec<ai::ChatMsg>,
    prompt: String,
    mode: ai::Mode,
    summary: Option<String>,
    lang: Option<String>,
    on_event: Channel<AiEvent>,
) -> AppResult<()> {
    // Daftar lebih dulu agar Stop yang masuk selama persiapan di bawah tetap membatalkan permintaan.
    let reg = jobs.register(&request_id);
    let current = match deck::read(&decks, &id) {
        Ok(c) => c,
        Err(e) => {
            jobs.finish(&request_id);
            return Err(e);
        }
    };
    let settings = load_ai_settings(&app);
    let messages = ai::build_messages(&history, &prompt, &current.html, mode, summary.as_deref());
    let system = ai::system_prompt(lang.as_deref().unwrap_or("en"));

    let ch = on_event.clone();
    let work = futures_util::future::Abortable::new(
        async move {
            ai::stream_chat(&settings, &system, &messages, |t| {
                let _ = ch.send(AiEvent::Delta { text: t.to_string() });
            })
            .await
        },
        reg,
    );
    let outcome = work.await;
    jobs.finish(&request_id);

    let done = |explanation: String, html: Option<String>, assets: Vec<String>, error: Option<AppError>| {
        let _ = on_event.send(AiEvent::Done { explanation, html, assets, error });
    };
    match outcome {
        Err(_aborted) => done(String::new(), None, vec![], Some(AppError::new("ai.cancelled"))),
        Ok(Err(e)) => done(String::new(), None, vec![], Some(e)),
        Ok(Ok((text, stop))) => match ai::decide(mode, &text) {
            // Pertanyaan/diskusi: hanya jawaban, file tidak disentuh.
            ai::Outcome::Answer(answer) => done(answer, None, vec![], None),
            ai::Outcome::Apply(reply) => {
                let explanation = reply.explanation.clone();
                match ai::apply_reply(&decks, &id, reply, stop.as_deref()) {
                    Ok(a) => done(explanation, Some(a.html), a.assets, None),
                    Err(e) => done(explanation, None, vec![], Some(e)),
                }
            }
        },
    }
    Ok(())
}

/// Ringkas percakapan lama (kumulatif dengan ringkasan sebelumnya) untuk memadatkan konteks.
#[tauri::command]
async fn ai_compact(app: AppHandle, summary: Option<String>, messages: Vec<ai::ChatMsg>) -> AppResult<String> {
    let settings = load_ai_settings(&app);
    ai::compact(&settings, summary.as_deref(), &messages).await
}

#[tauri::command]
fn ai_cancel(jobs: State<ai::AiJobs>, request_id: String) {
    jobs.cancel(&request_id);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(Decks::default())
        .manage(watcher::WatcherState::default())
        .manage(ai::AiJobs::default())
        .register_uri_scheme_protocol("slide", |ctx, request| {
            let decks = ctx.app_handle().state::<Decks>();
            let range = request.headers().get("range").and_then(|v| v.to_str().ok());
            protocol::handle(&decks, request.uri().path(), request.uri().query(), range)
        })
        .setup(|app| {
            // Library lama (jika ada) masuk riwayat, lalu semua deck di riwayat dikenali lagi
            // supaya route `#/studio/<id>` tetap terbuka setelah reload/restart.
            if let Err(e) = migrate_legacy_library(app.handle()) {
                eprintln!("migrasi library lama gagal: {e}");
            }
            app.state::<Decks>().insert_known(&load_recent(app.handle()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            deck_open,
            recent_list,
            recent_remove,
            state_load,
            state_set,
            state_reset,
            deck_create,
            deck_read,
            deck_write,
            deck_draft_set,
            deck_draft_clear,
            deck_write_assets,
            deck_history,
            deck_restore,
            deck_update_meta,
            deck_import_asset,
            chat_load,
            chat_retire_legacy,
            thread_index_load,
            thread_index_save,
            thread_load,
            thread_save,
            thread_delete,
            watch_deck,
            unwatch_deck,
            app_get_language,
            app_set_language,
            ai_presets,
            ai_get_settings,
            ai_has_key,
            ai_set_settings,
            ai_set_key,
            ai_clear_key,
            ai_test,
            ai_list_models,
            ai_generate,
            ai_cancel,
            ai_compact
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_supported_languages_are_accepted() {
        assert!(valid_language("en") && valid_language("id"));
        for bad in ["", "EN", "fr", "en-US", "id ", "../x"] {
            assert!(!valid_language(bad), "{bad}");
        }
    }
}
