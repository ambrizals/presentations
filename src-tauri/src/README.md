# `src-tauri/src/`: Rust modules

| File | Responsibility |
|---|---|
| `main.rs` | Binary entry; calls `tauri_app_lib::run()`. |
| `lib.rs` | App wiring: plugins, `LibraryState`, the `slide` URI scheme, and **every Tauri command** ([`../../docs/ipc-commands.md`](../../docs/ipc-commands.md)), including AI settings/streaming/compaction commands and the language setting. Commands are thin: they resolve the library root and call into the modules below. |
| `error.rs` | `AppError { code, params }`: coded errors serialized as `{ code, params }` and translated in the frontend. `AppError::io` wraps raw system errors. |
| `library.rs` | Scans the library (`scan`), reads `meta.json` with fallbacks (`<title>`, folder name) in `read_presentation`; hidden folders and non-decks are skipped. |
| `protocol.rs` | The `slide://` scheme: safe path resolution (`resolve`), bridge/editor injection by mode (`inject_bridge`, `parse_mode`), Range support (`parse_range`), and the injected bridge/thumb scripts. |
| `editor.js` | The visual-editor script injected **only** with `?mode=edit` (selection overlay, direct text editing, live apply, shortcuts). Embedded with `include_str!`; not a Rust file. |
| `deck.rs` | All file operations for one presentation: create (localized template), read, atomic write, snapshots/history/restore, meta update, AI assets, media import, delete, and conversation (thread) storage. |
| `ai.rs` | AI client: provider presets and settings validation, Keychain access, SSE parsing, request building for Anthropic and OpenAI-compatible APIs (Kilo, OpenAI, OpenRouter, Ollama, custom), the system prompt and message builder, reply parsing/validation (`decide`, `apply_reply`), model listing, test connection, and compaction. |
| `state.rs` | Merging a key into a deck's persistent viewer state with size limits. |
| `watcher.rs` | Debounced file watcher that emits `deck-changed` for the open deck, ignoring `.studio/` and temp files. |

## Invariants

- **Path safety:** every presentation path goes through `deck_dir` (id validation + canonicalize + containment) or `protocol::resolve`. Never join user input onto the library root yourself.
- **Atomic writes:** use `atomic_write` (temp file + rename) for anything the user could lose.
- **Errors are codes.** Add the code to `src/i18n/locales/{en,id}/errors.json`; `tests/errors-parity.test.ts` scans this folder for `AppError::new("…")`.
- **Ask mode never applies changes**, whatever the model returns (`ai::decide`).
- Keep unit tests next to the code; network paths are covered by `#[ignore]` live tests only.

## Adding a command

See the `tauri-ipc` skill: implement in the module, wrap in `lib.rs`, register in `generate_handler!`, document it in `docs/ipc-commands.md`, add error codes with translations, add tests, and call it from the frontend with `errorText` for failures.
