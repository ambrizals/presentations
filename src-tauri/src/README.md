# `src-tauri/src/`: Rust backend (DDD per bounded context)

The code is split **per context first, then per layer**. A context owns one slice of the product; inside it the layers keep rules, use cases and I/O apart so each file can be read on its own.

```
interface  →  application  →  domain
                  ↓
           infrastructure  →  domain
```

| Layer | What it holds | May use | Must not use |
|---|---|---|---|
| `domain/` | Data shapes and pure rules (validation, parsing, ids, prompts). No I/O. | `shared::error`, other contexts' **domain** only when it is the same concept (e.g. `ai` uses `deck::domain`) | `tauri`, `reqwest`, `keyring`, `notify`, `std::fs`, `infrastructure`, `interface` |
| `application/` | Use cases: one function per thing the user can do. Orchestrates domain rules and infrastructure. | `domain`, `infrastructure`, other contexts' `application` | `interface` |
| `infrastructure/` | Everything that touches the outside: disk, Keychain, HTTP, the Tauri store, the file watcher. | `domain` | `interface` |
| `interface.rs` | `#[tauri::command]` functions and the `slide://` handler. Translate IPC arguments into a use case call and nothing else. | everything below it | |

Small contexts keep one file per layer (`domain.rs`, `application.rs`, `infrastructure.rs`) instead of a folder; the rules are the same. `tests/architecture.test.ts` enforces the `domain`/`application`/`interface` rules above.

## Contexts

| Context | Owns | Docs |
|---|---|---|
| [`deck/`](deck/README.md) | One presentation on disk: create from template, read/write with snapshots, drafts, history/restore, meta, assets and media import. | |
| [`library/`](library/README.md) | The history of opened folders, the `id -> folder` registry (`Decks`), opening decks, migrating the old library. | |
| [`threads/`](threads/README.md) | Conversation storage per deck (`.studio/`). | |
| [`viewer_state/`](viewer_state/README.md) | The presenter's persistent state per deck. | |
| [`settings/`](settings/README.md) | The UI language. | |
| [`watcher/`](watcher/README.md) | Debounced file watching that emits `deck-changed`. | |
| [`preview/`](preview/README.md) | The `slide://` protocol and the scripts injected into served decks. | [`../../docs/editing-pipeline.md`](../../docs/editing-pipeline.md) |
| [`ai/`](ai/README.md) | Providers, Keychain, streaming, prompts, reply parsing/applying, compaction. | [`../../docs/security.md`](../../docs/security.md) |
| [`shared/`](shared/README.md) | `AppError`, atomic writes, clocks, store file names: used by every context. | |

## Top-level files

| File | Responsibility |
|---|---|
| `main.rs` | Binary entry; calls `tauri_app_lib::run()`. |
| `lib.rs` | **Wiring only**: plugins, managed state (`Decks`, `WatcherState`, `AiJobs`), the `slide` URI scheme, the startup migration, and `generate_handler!` listing every command by its full path (`ai::interface::ai_generate`). No logic lives here. |

## Invariants

- **Path safety:** every presentation path goes through `deck::infrastructure::file_store::deck_dir` (the id must be registered in `Decks`; then canonicalize, is a dir, still has `index.html`) or `preview::infrastructure::files::resolve` (containment inside that one deck folder). An `id` from the webview is only ever a lookup key, never part of a path.
- **Atomic writes:** use `shared::fs::atomic_write` (temp file + rename) for anything the user could lose.
- **Errors are codes.** Add the code to `src/i18n/locales/{en,id}/errors.json`; `tests/errors-parity.test.ts` scans this folder (recursively) for `AppError::new("…")`.
- **Ask mode never applies changes**, whatever the model returns (`ai::domain::prompt::decide`).
- Tests sit in `tests.rs` next to the context's `mod.rs`; network paths are covered by `#[ignore]` live tests only.

## Adding a command

See the `tauri-ipc` skill: put the rule in `domain/`, the use case in `application/`, any I/O in `infrastructure/`, wrap it in the context's `interface.rs`, register the full path in `lib.rs`'s `generate_handler!`, document it in `docs/ipc-commands.md`, add error codes with translations, add tests, and call it from the frontend with `errorText` for failures.
