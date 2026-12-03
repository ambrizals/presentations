# IPC commands, events and error shape

Every Tauri command is defined in `src-tauri/src/lib.rs` and registered in `generate_handler![...]`. The frontend calls them with `invoke("name", { args })` from `@tauri-apps/api/core`. Argument names are **camelCase on the JS side** for multi-word names (Tauri converts them), e.g. `request_id` is passed as `requestId`.

`tests/docs.test.ts` fails if a registered command is missing from the tables below (or a documented command no longer exists), so keep this file in sync when you add or rename a command. See the `tauri-ipc` skill (`.claude/skills/tauri-ipc/SKILL.md`) for the full checklist.

## Error shape

Fallible commands return `Result<T, AppError>` (`src-tauri/src/error.rs`). On the JS side the `invoke` promise rejects with an **object**, not a string:

```json
{ "code": "deck.not_found", "params": { "path": "..." } }
```

Show it with `errorText(e)` from `src/lib/errors.ts`, which translates `errors.<code>` in the active language. Every code must exist in `src/i18n/locales/{en,id}/errors.json` (checked by `tests/errors-parity.test.ts`). Raw provider/system text travels in `params.detail` and is appended through the `{suffix}` placeholder.

## Library and viewer state

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `get_library_path` | – | `string \| null` | Folder chosen by the user (stored in `settings.json`, key `library_path`). |
| `set_library_path` | `path` | – | Must be an existing directory. |
| `list_presentations` | – | `Presentation[]` | Scans immediate sub-folders that contain `index.html`; hidden folders (`.name`) are skipped. |
| `state_load` | `id` | JSON object | Persistent per-presentation state (`state.json`), used by `Deck.state`. |
| `state_set` | `id`, `key`, `value` | – | Key ≤ 200 chars, whole state ≤ 1 MB. |
| `state_reset` | `id` | – | Used by the viewer's "Reset data". |

## Presentation files (`deck_*`)

`id` is always the folder name of a presentation inside the library (a single path component, never hidden).

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `deck_create` | `title`, `lang?` | new `id` | Copies the template, localizing placeholder text for `lang` (`template/strings.json`). |
| `deck_read` | `id` | `{ html, meta }` | `meta` is the raw `meta.json` text (`"{}"` when missing). |
| `deck_write` | `id`, `html`, `source` | – | `source` is `ai`, `manual` or `restore`. Atomic write; snapshots the previous content first. |
| `deck_write_assets` | `id`, `files` | written paths | Files from AI replies; only `assets/**` with extensions `svg,css,js,json,txt`, ≤ 200 KB each. |
| `deck_history` | `id` | `Snapshot[]` | Newest first, from `.studio/history/`. |
| `deck_restore` | `id`, `name` | restored html | Writes the snapshot back (and snapshots the current version). |
| `deck_update_meta` | `id`, `meta` | – | Must be valid JSON. |
| `deck_delete` | `id` | – | Removes the folder and its saved viewer state. |
| `deck_import_asset` | `id`, `path` | `assets/<name>` | Copies a user-chosen media file (png, jpg, jpeg, gif, webp, svg, mp4, webm, mp3, wav, ogg, m4a; ≤ 50 MB). Rejects symlinks. |
| `watch_deck` | `id` | – | Starts a file watcher; emits `deck-changed` (see below). |
| `unwatch_deck` | – | – | Stops the watcher. |

## Conversations (`thread_*`, `chat_*`)

Conversations ("threads") are chat sessions stored per presentation in `<deck>/.studio/threads/` (`index.json` + one `<tid>.json` each). `tid` matches `[a-z0-9_-]{1,64}`; payloads must be JSON objects ≤ 1 MB.

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `thread_index_load` | `id` | `string \| null` | Raw JSON text, `null` when the index does not exist yet. |
| `thread_index_save` | `id`, `json` | – | |
| `thread_load` | `id`, `tid` | `string \| null` | |
| `thread_save` | `id`, `tid`, `json` | – | |
| `thread_delete` | `id`, `tid` | – | Deleting a missing thread succeeds. |
| `chat_load` | `id` | `string \| null` | Legacy single-file chat (`.studio/chat.json`); only used once to migrate into a thread. |
| `chat_retire_legacy` | `id` | – | Renames the legacy file to `chat.json.migrated`. |

## AI

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `ai_presets` | – | `Preset[]` | Provider presets (Anthropic, Kilo Code, OpenAI, OpenRouter, Ollama, custom) with fallback model lists. |
| `ai_get_settings` | – | `{ provider, base_url, model, has_key }` | The API key itself is never returned. |
| `ai_has_key` | `provider` | `boolean` | |
| `ai_set_settings` | `settings` | normalized settings | Validates provider, URL scheme (`http`/`https`) and model. |
| `ai_set_key` | `provider`, `key` | – | Stored in the OS Keychain (service `com.presentation.ambrizals`, user `ai:<provider>`). |
| `ai_clear_key` | `provider` | – | |
| `ai_test` | `settings` | `{ base_url, model }` | Small non-streaming request; the frontend builds the "Connected to…" sentence. |
| `ai_list_models` | `settings` | `string[]` | Calls the provider's `/models`; filters out non-text models. |
| `ai_generate` | `id`, `requestId`, `history`, `prompt`, `mode`, `summary?`, `lang?`, `onEvent` | – | Streams over a `Channel`; see below. `mode` is `ask` or `edit`. |
| `ai_compact` | `summary?`, `messages` | summary text | Summarizes older turns (cumulative with the previous summary). |
| `ai_cancel` | `requestId` | – | Aborts a running `ai_generate`. |

### `ai_generate` channel events

`onEvent` receives objects tagged by `type`:

- `{ "type": "delta", "text": "..." }`: a streamed chunk of the raw model reply.
- `{ "type": "done", "explanation": "...", "html": "..."|null, "assets": ["assets/x.svg"], "error": AppError|null }`: sent exactly once. `html` is the new `index.html` **already written to disk** (with a snapshot); `null` for plain answers (Ask mode, questions) or on error. On error the deck is left untouched.

## App settings

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `app_get_language` | – | `"en" \| "id" \| null` | Saved UI language; `null` means "detect from the system". |
| `app_set_language` | `language` | – | Rejects languages that are not in the supported list (`LANGUAGES` in `lib.rs`, mirrored by `src/i18n/locales/index.ts`). |

## Events

| Event | Payload | Emitted by | Meaning |
|---|---|---|---|
| `deck-changed` | `{ id }` | the file watcher (`watch_deck`) | A relevant file in the watched presentation changed on disk (changes under `.studio/` and `*.tmp-write` are ignored). Debounced by 300 ms. |

## Custom URI scheme

`slide://localhost/<id>/<file>` (Windows: `http://slide.localhost/...`) serves files of a presentation to the sandboxed iframe. See [`architecture.md`](architecture.md#the-slide-protocol) for the `?mode=` variants and Range support.
