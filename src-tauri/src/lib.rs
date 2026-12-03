mod ai;
mod error;
mod deck;
mod library;
mod protocol;
mod state;
mod watcher;

use error::{AppError, AppResult};
use library::Presentation;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = "settings.json";
const KEY_LIBRARY: &str = "library_path";
const STATE_FILE: &str = "state.json";
const KEY_AI: &str = "ai";
const KEY_LANGUAGE: &str = "language";
/// Bahasa UI yang didukung; harus sama dengan `src/i18n/locales/index.ts`.
const LANGUAGES: [&str; 2] = ["en", "id"];

fn valid_language(code: &str) -> bool {
    LANGUAGES.contains(&code)
}

#[derive(Default)]
struct LibraryState(Mutex<Option<PathBuf>>);

fn current(state: &LibraryState) -> Option<PathBuf> {
    state.0.lock().unwrap().clone()
}

#[tauri::command]
fn get_library_path(state: State<LibraryState>) -> Option<String> {
    current(&state).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn set_library_path(app: AppHandle, state: State<LibraryState>, path: String) -> AppResult<()> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err(AppError::new("library.missing").with("path", &path));
    }
    let store = app.store(STORE_FILE).map_err(AppError::io)?;
    store.set(KEY_LIBRARY, path);
    store.save().map_err(AppError::io)?;
    *state.0.lock().unwrap() = Some(p);
    Ok(())
}

#[tauri::command]
fn list_presentations(state: State<LibraryState>) -> AppResult<Vec<Presentation>> {
    let root = current(&state).ok_or_else(|| AppError::new("library.not_set"))?;
    if !root.is_dir() {
        return Err(AppError::new("library.missing").with("path", root.display()));
    }
    library::scan(&root).map_err(AppError::io)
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

fn library_root(state: &LibraryState) -> AppResult<PathBuf> {
    current(state).ok_or_else(|| AppError::new("library.not_set"))
}

#[tauri::command]
fn deck_create(state: State<LibraryState>, title: String, lang: Option<String>) -> AppResult<String> {
    deck::create(&library_root(&state)?, &title, lang.as_deref().unwrap_or("en"))
}

#[tauri::command]
fn deck_read(state: State<LibraryState>, id: String) -> AppResult<deck::DeckData> {
    deck::read(&library_root(&state)?, &id)
}

#[tauri::command]
fn deck_write(state: State<LibraryState>, id: String, html: String, source: String) -> AppResult<()> {
    deck::write(&library_root(&state)?, &id, &html, &source)
}

#[tauri::command]
fn deck_write_assets(state: State<LibraryState>, id: String, files: Vec<deck::AssetFile>) -> AppResult<Vec<String>> {
    deck::write_assets(&library_root(&state)?, &id, &files)
}

#[tauri::command]
fn deck_history(state: State<LibraryState>, id: String) -> AppResult<Vec<deck::Snapshot>> {
    deck::history(&library_root(&state)?, &id)
}

#[tauri::command]
fn deck_restore(state: State<LibraryState>, id: String, name: String) -> AppResult<String> {
    deck::restore(&library_root(&state)?, &id, &name)
}

#[tauri::command]
fn deck_update_meta(state: State<LibraryState>, id: String, meta: String) -> AppResult<()> {
    deck::update_meta(&library_root(&state)?, &id, &meta)
}

#[tauri::command]
fn deck_import_asset(state: State<LibraryState>, id: String, path: String) -> AppResult<String> {
    deck::import_asset(&library_root(&state)?, &id, std::path::Path::new(&path))
}

#[tauri::command]
fn chat_load(state: State<LibraryState>, id: String) -> AppResult<Option<String>> {
    deck::chat_load(&library_root(&state)?, &id)
}

#[tauri::command]
fn chat_retire_legacy(state: State<LibraryState>, id: String) -> AppResult<()> {
    deck::chat_retire_legacy(&library_root(&state)?, &id)
}

#[tauri::command]
fn thread_index_load(state: State<LibraryState>, id: String) -> AppResult<Option<String>> {
    deck::thread_index_load(&library_root(&state)?, &id)
}

#[tauri::command]
fn thread_index_save(state: State<LibraryState>, id: String, json: String) -> AppResult<()> {
    deck::thread_index_save(&library_root(&state)?, &id, &json)
}

#[tauri::command]
fn thread_load(state: State<LibraryState>, id: String, tid: String) -> AppResult<Option<String>> {
    deck::thread_load(&library_root(&state)?, &id, &tid)
}

#[tauri::command]
fn thread_save(state: State<LibraryState>, id: String, tid: String, json: String) -> AppResult<()> {
    deck::thread_save(&library_root(&state)?, &id, &tid, &json)
}

#[tauri::command]
fn thread_delete(state: State<LibraryState>, id: String, tid: String) -> AppResult<()> {
    deck::thread_delete(&library_root(&state)?, &id, &tid)
}

#[tauri::command]
fn deck_delete(app: AppHandle, state: State<LibraryState>, id: String) -> AppResult<()> {
    deck::delete(&library_root(&state)?, &id)?;
    // Hapus juga state persisten presentasi itu.
    if let Ok(store) = app.store(STATE_FILE) {
        store.delete(&id);
        let _ = store.save();
    }
    Ok(())
}

#[tauri::command]
fn watch_deck(
    app: AppHandle,
    state: State<LibraryState>,
    watcher: State<watcher::WatcherState>,
    id: String,
) -> AppResult<()> {
    let dir = deck::deck_dir(&library_root(&state)?, &id)?;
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
    lib: State<'_, LibraryState>,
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
    let root = library_root(&lib)?;
    let current = deck::read(&root, &id)?;
    let settings = load_ai_settings(&app);
    let messages = ai::build_messages(&history, &prompt, &current.html, mode, summary.as_deref());
    let system = ai::system_prompt(lang.as_deref().unwrap_or("en"));

    let ch = on_event.clone();
    let (work, handle) = futures_util::future::abortable(async move {
        ai::stream_chat(&settings, &system, &messages, |t| {
            let _ = ch.send(AiEvent::Delta { text: t.to_string() });
        })
        .await
    });
    jobs.0.lock().unwrap().insert(request_id.clone(), handle);
    let outcome = work.await;
    jobs.0.lock().unwrap().remove(&request_id);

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
                match ai::apply_reply(&root, &id, reply, stop.as_deref()) {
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
    if let Some(h) = jobs.0.lock().unwrap().remove(&request_id) {
        h.abort();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(LibraryState::default())
        .manage(watcher::WatcherState::default())
        .manage(ai::AiJobs::default())
        .register_uri_scheme_protocol("slide", |ctx, request| {
            let state = ctx.app_handle().state::<LibraryState>();
            let range = request.headers().get("range").and_then(|v| v.to_str().ok());
            protocol::handle(current(&state), request.uri().path(), request.uri().query(), range)
        })
        .setup(|app| {
            // Pulihkan path library dari sesi sebelumnya.
            let store = app.store(STORE_FILE)?;
            if let Some(path) = store.get(KEY_LIBRARY).and_then(|v| v.as_str().map(PathBuf::from)) {
                *app.state::<LibraryState>().0.lock().unwrap() = Some(path);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_library_path,
            set_library_path,
            list_presentations,
            state_load,
            state_set,
            state_reset,
            deck_create,
            deck_read,
            deck_write,
            deck_write_assets,
            deck_history,
            deck_restore,
            deck_update_meta,
            deck_delete,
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
