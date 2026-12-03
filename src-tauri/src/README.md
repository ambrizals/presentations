# `src-tauri/src/`: Rust modules

| File | Responsibility |
|---|---|
| `main.rs` | Binary entry; calls `tauri_app_lib::run()`. |
| `lib.rs` | App wiring: plugins, the `Decks` registry, the `slide` URI scheme, and **every Tauri command** ([`../../docs/ipc-commands.md`](../../docs/ipc-commands.md)), including AI settings/streaming/compaction commands and the language setting. Commands are thin: they resolve the deck id through `Decks` and call into the modules below. Also owns the history store and the one-time migration of the old library. |
| `error.rs` | `AppError { code, params }`: coded errors serialized as `{ code, params }` and translated in the frontend. `AppError::io` wraps raw system errors. |
| `recent.rs` | Deck history and registry: `Decks` (`id -> folder`, `register` validates `index.html`, plus in-memory unsaved-`index.html` drafts), stable `deck_id_for` (FNV-1a of the canonical path), `touch`/`remove` (max 100), `describe` (current metadata, `missing` flag) and `migrate_library` (old library -> history). |
| `library.rs` | Reads one deck's metadata (`read_presentation`: `meta.json` with fallbacks `<title>`, folder name) and `scan`, which only the legacy-library migration uses. |
| `protocol.rs` | The `slide://localhost/<id>/<file>` scheme: deck lookup by id (`split_deck_path`), safe path resolution inside the deck folder (`resolve`), bridge/editor injection by mode (`inject_bridge`, `parse_mode`), Range support (`parse_range`), and the injected bridge/thumb scripts. |
| `editor-geom.js` | Pure geometry (`DeckGeom`: anchor-fixed resize incl. rotation, rotation angle, box-sizing conversion, snapping) concatenated in front of `editor.js`; unit-tested in `tests/editor-geom.test.ts`. |
| `flow-geom.js` | Pure flowchart connector geometry (`DeckFlow.edge`), injected before `editor.js` in edit mode so arrows follow nodes live while dragging. `tests/flow-geom.test.ts` checks it produces exactly what `src/lib/flowchart.ts` writes to the source. |
| `editor.js` | The visual-editor script injected **only** with `?mode=edit` (selection overlay, direct text editing, live apply, shortcuts). Embedded with `include_str!`; not a Rust file. |
| `deck.rs` | All file operations for one presentation: create (localized template, inside a user-chosen parent folder), read, atomic write, snapshots/history/restore, meta update, AI assets, media import, and conversation (thread) storage. Deleting a deck is deliberately not supported. |
| `ai.rs` | AI client: provider presets and settings validation, Keychain access, SSE parsing, request building for Anthropic and OpenAI-compatible APIs (Kilo, OpenAI, OpenRouter, Ollama, custom), the system prompt and message builder, reply parsing/validation (`decide`, `apply_reply`), model listing, test connection, and compaction. |
| `state.rs` | Merging a key into a deck's persistent viewer state with size limits. |
| `watcher.rs` | Debounced file watcher that emits `deck-changed` for the open deck, ignoring `.studio/` and temp files. |

## Invariants

- **Path safety:** every presentation path goes through `deck_dir` (the id must be registered in `Decks`; then canonicalize, is a dir, still has `index.html`) or `protocol::resolve` (containment inside that one deck folder). An `id` from the webview is only ever a lookup key, never part of a path.
- **Atomic writes:** use `atomic_write` (temp file + rename) for anything the user could lose.
- **Errors are codes.** Add the code to `src/i18n/locales/{en,id}/errors.json`; `tests/errors-parity.test.ts` scans this folder for `AppError::new("…")`.
- **Ask mode never applies changes**, whatever the model returns (`ai::decide`).
- Keep unit tests next to the code; network paths are covered by `#[ignore]` live tests only.

## Adding a command

See the `tauri-ipc` skill: implement in the module, wrap in `lib.rs`, register in `generate_handler!`, document it in `docs/ipc-commands.md`, add error codes with translations, add tests, and call it from the frontend with `errorText` for failures.
