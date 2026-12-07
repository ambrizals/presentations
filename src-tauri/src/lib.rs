mod ai;
mod shared;
mod deck;
mod threads;
mod library;
mod viewer_state;
mod preview;
mod settings;
mod watcher;

use library::application::migrate::migrate_legacy_library;
use library::infrastructure::decks_registry::Decks;
use library::infrastructure::recent_store::load_recent;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(Decks::default())
        .manage(watcher::infrastructure::WatcherState::default())
        .manage(ai::infrastructure::jobs::AiJobs::default())
        .manage(ai::infrastructure::pending::PendingStore::default())
        .register_uri_scheme_protocol("slide", |ctx, request| {
            let decks = ctx.app_handle().state::<Decks>();
            let range = request.headers().get("range").and_then(|v| v.to_str().ok());
            preview::interface::handle(&decks, request.uri().path(), request.uri().query(), range)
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
            library::interface::deck_open,
            library::interface::recent_list,
            library::interface::recent_remove,
            viewer_state::interface::state_load,
            viewer_state::interface::state_set,
            viewer_state::interface::state_reset,
            deck::interface::deck_create,
            deck::interface::deck_read,
            deck::interface::deck_write,
            deck::interface::deck_draft_set,
            deck::interface::deck_draft_clear,
            deck::interface::deck_write_assets,
            deck::interface::deck_history,
            deck::interface::deck_restore,
            deck::interface::deck_update_meta,
            deck::interface::deck_import_asset,
            threads::interface::chat_load,
            threads::interface::chat_retire_legacy,
            threads::interface::thread_index_load,
            threads::interface::thread_index_save,
            threads::interface::thread_load,
            threads::interface::thread_save,
            threads::interface::thread_delete,
            watcher::interface::watch_deck,
            watcher::interface::unwatch_deck,
            settings::interface::app_get_language,
            settings::interface::app_set_language,
            ai::interface::ai_presets,
            ai::interface::ai_get_settings,
            ai::interface::ai_has_key,
            ai::interface::ai_set_settings,
            ai::interface::ai_set_key,
            ai::interface::ai_clear_key,
            ai::interface::ai_test,
            ai::interface::ai_list_models,
            ai::interface::ai_generate,
            ai::interface::ai_cancel,
            ai::interface::ai_compact,
            ai::interface::ai_modes_get,
            ai::interface::ai_modes_set,
            ai::interface::ai_apply_pending,
            ai::interface::ai_discard_pending
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
