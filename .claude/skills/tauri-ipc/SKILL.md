---
name: tauri-ipc
description: Step-by-step checklist for adding or changing a Tauri command in Presentation Studio end to end (Rust function, AppError codes, registration, capability, TypeScript invoke, translations, tests, docs). Use whenever you add, rename or change a command, event, or the error shape.
---

# Adding a Tauri command

Reference: `docs/ipc-commands.md` (the table is checked by `tests/docs.test.ts`), `src-tauri/src/lib.rs`, `src-tauri/src/README.md` (layers).

## Checklist

1. **Pick the context** (`deck`, `library`, `threads`, `ai`, … see `src-tauri/src/README.md`) and put the logic in its layers: a pure rule in `domain/`, a use case in `application/` (a plain function returning `AppResult<T>` from `crate::shared::error`), any disk/HTTP/Keychain/store access in `infrastructure/`. Make it unit-testable (take `root: &Path` etc., not Tauri state). Path rules: use `deck_dir` (`deck/infrastructure/file_store.rs`) / `resolve` (`preview/infrastructure/files.rs`); writes via `atomic_write` (`shared/fs.rs`). `domain/` must stay free of `tauri`, `reqwest`, `keyring`, `notify` and `std::fs` (tested).
2. **Errors as codes**: `Err(AppError::new("scope.code").with("path", p))`. Raw system errors: `AppError::io(e)`. Never put a human sentence in Rust.
3. **Wrap in the context's `interface.rs`** (the only place with `#[tauri::command]`):
   ```rust
   #[tauri::command]
   pub fn deck_something(decks: State<Decks>, id: String) -> AppResult<()> {
       application::something::run(&decks, &id)
   }
   ```
   Register it by full path in `tauri::generate_handler![ … ]` in `lib.rs` (`deck::interface::deck_something`). Async commands for network work (`async fn`, return `AppResult`).
4. **Capabilities**: custom app commands need no permission entry. A new *plugin* API used from JS needs a permission in `src-tauri/capabilities/default.json`.
5. **Frontend call**: `await invoke<T>("deck_something", { id })`. Multi-word argument names are camelCase in JS (`request_id` → `requestId`). Catch with `errorText(e)` (`src/lib/errors.ts`).
6. **Translations**: add `errors.scope.code` to `src/i18n/locales/en/errors.json` and `id/errors.json` (parity is tested). Use `{suffix}` if the error carries `detail`.
7. **Tests**: Rust unit tests in the context's `tests.rs` (happy path, invalid id, traversal `../`, symlink escape if it touches files, size limits). Frontend: mock `invoke` with `vi.mock("@tauri-apps/api/core", …)` (see `useThreads.test.ts`).
8. **Docs**: add a row in the right table of `docs/ipc-commands.md`; update the README of the folder where you added a file (every `.rs` file must be named there; tested).
9. **E2E mock**: if the UI uses the command, add it to the mock server in `tests/e2e/server.mjs`.

## Streaming commands

Use a `tauri::ipc::Channel<Event>` argument (see `ai_generate`). Send `delta` events, then exactly one terminal event (`done`) that carries an optional `AppError`. Make long calls cancellable with `futures_util::future::abortable` and an entry in the job map (`ai_cancel`).

## Events

Emit from Rust with `app.emit("name", payload)`, listen with `listen()` from `@tauri-apps/api/event`; document it under "Events" in `docs/ipc-commands.md`.

## Gotchas

- Tauri serializes `AppError` as `{ code, params }`; do not return `String` errors.
- `invoke` argument keys must match the Rust parameter names (camelCase↔snake_case conversion applies to top-level names only).
- Changing `tauri.conf.json` or capabilities requires restarting `pnpm tauri dev`.
