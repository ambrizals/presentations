# IPC commands, events and error shape

Every Tauri command is defined in the `interface.rs` of its bounded context (`src-tauri/src/<context>/interface.rs`) and registered by full path in `generate_handler![...]` in `src-tauri/src/lib.rs`. The frontend calls them with `invoke("name", { args })` from `@tauri-apps/api/core`. Argument names are **camelCase on the JS side** for multi-word names (Tauri converts them), e.g. `request_id` is passed as `requestId`.

`tests/docs.test.ts` fails if a registered command is missing from the tables below (or a documented command no longer exists), so keep this file in sync when you add or rename a command. See the `tauri-ipc` skill (`.claude/skills/tauri-ipc/SKILL.md`) for the full checklist.

## Error shape

Fallible commands return `Result<T, AppError>` (`src-tauri/src/shared/error.rs`). On the JS side the `invoke` promise rejects with an **object**, not a string:

```json
{ "code": "deck.not_found", "params": { "path": "..." } }
```

Show it with `errorText(e)` from `src/lib/errors.ts`, which translates `errors.<code>` in the active language. Every code must exist in `src/i18n/locales/{en,id}/errors.json` (checked by `tests/errors-parity.test.ts`). Raw provider/system text travels in `params.detail` and is appended through the `{suffix}` placeholder.

## Opening decks, history and viewer state

A presentation is **one folder anywhere on disk** that contains `index.html`. There is no library folder: opening a folder records it in the history (`settings.json`, key `recent_decks`, newest first, max 100). The old `library_path` setting is migrated once at startup (each deck inside it is added to the history, and its viewer state moves to the new id), then removed.

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `deck_open` | `path` | `{ id, title }` | Registers the folder (must contain `index.html`, else `deck.not_a_deck`) and moves it to the top of the history. |
| `recent_list` | – | `Recent[]` | History, newest first, with current `meta.json`/`<title>` info. `missing: true` when the folder no longer exists. |
| `recent_remove` | `id` | – | Removes the entry and its saved viewer state. The folder on disk is never touched. |
| `state_load` | `id` | JSON object | Persistent per-presentation state (`state.json`), used by `Deck.state`. |
| `state_set` | `id`, `key`, `value` | – | Key ≤ 200 chars, whole state ≤ 1 MB. |
| `state_reset` | `id` | – | Used by the viewer's "Reset data". |

## Presentation files (`deck_*`)

`id` is an **opaque, stable identifier** for a folder (12 hex characters, a hash of its canonical path), returned by `deck_open`/`deck_create`/`recent_list`. Rust resolves it through a registry (`recent::Decks`) rebuilt from the history at startup; an id it does not know fails with `deck.not_found`. The webview never sends deck paths (except the user-chosen `path` of `deck_open` and `deck_import_asset`).

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `deck_create` | `parent`, `title`, `lang?` | `{ id, title }` | Creates `<parent>/<slug-of-title>` from the template (localizing placeholder text for `lang`, `template/strings.json`) and opens it. |
| `deck_read` | `id` | `{ html, meta }` | `meta` is the raw `meta.json` text (`"{}"` when missing). |
| `deck_write` | `id`, `html`, `source` | – | `source` is `ai`, `manual` or `restore`. Atomic write; snapshots the previous content first. |
| `deck_draft_set` | `id`, `html` | – | Auto save off: keeps the unsaved `index.html` **in memory only** (≤ 2 MB, registered decks only). The Studio preview/thumbnails read it through `slide://…?draft=1`; the real Viewer never does. Dropped by any `deck_write`. |
| `deck_draft_clear` | `id` | – | Discards the in-memory draft (leaving the Studio, discarding changes, or a fresh load). |
| `deck_write_assets` | `id`, `files` | written paths | Files from AI replies; only `assets/**` with extensions `svg,css,js,json,txt`, ≤ 200 KB each. |
| `deck_history` | `id` | `Snapshot[]` | Newest first, from `.studio/history/`. |
| `deck_restore` | `id`, `name` | restored html | Writes the snapshot back (and snapshots the current version). |
| `deck_update_meta` | `id`, `meta` | – | Must be valid JSON. |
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
| `ai_generate` | `id`, `requestId`, `history`, `prompt`, `mode`, `summary?`, `lang?`, `onEvent` | – | Streams over a `Channel`; see below. `mode` is a mode id (`ask`, `edit` or a custom id); Rust resolves its permissions, the webview never sends them. Unknown id → `ai.mode_unknown`. |
| `ai_compact` | `summary?`, `messages` | summary text | Summarizes older turns (cumulative with the previous summary). |
| `ai_cancel` | `requestId` | – | Aborts a running `ai_generate`. |
| `ai_modes_get` | – | `AiMode[]` | Built-in `ask` and `edit` followed by the custom modes. `AiMode = { id, name, description, permissions: { edit_slides, write_assets, edit_meta, review_first }, instructions, builtin }`. |
| `ai_modes_set` | `custom` | `AiMode[]` | Validates and saves the custom modes (id slug, name ≤ 40, description ≤ 160, instructions ≤ 2000, max 12; `ask`/`edit` ids refused) under the separate `ai_modes` store key. Returns the full list. |
| `ai_apply_pending` | `id`, `requestId` | `{ html, assets, meta }` | Applies the reply held by a `review_first` mode (re-validated, single use). `ai.no_pending` if it expired or was replaced. |
| `ai_discard_pending` | `id`, `requestId` | – | Drops the held reply; nothing is written. |

### `ai_generate` channel events

`onEvent` receives objects tagged by `type`:

- `{ "type": "delta", "text": "..." }`: a streamed chunk of the raw model reply.
- `{ "type": "done", "explanation": "...", "html": "..."|null, "assets": ["assets/x.svg"], "meta": "..."|null, "applied": bool, "error": AppError|null }`: sent exactly once.
  - `applied: true`: the change is **already written to disk**. `html` is the new `index.html` (written with a snapshot) or `null` when the reply only touched assets/meta; `meta` is the new `meta.json` text if it changed.
  - `applied: false` with `html`/`assets`/`meta` set: the mode has `review_first`, the validated reply is **held** in memory and nothing is written until `ai_apply_pending`.
  - Plain answers (Ask, read-only modes, questions) and errors have `html: null`. A reply that goes beyond the mode's permissions fails whole with `ai.permission_denied`; on any error the deck is left untouched.

## App settings

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `app_get_language` | – | `"en" \| "id" \| null` | Saved UI language; `null` means "detect from the system". |
| `app_set_language` | `language` | – | Rejects languages that are not in the supported list (`LANGUAGES` in `settings/domain.rs`, mirrored by `src/i18n/locales/index.ts`). |

## Events

| Event | Payload | Emitted by | Meaning |
|---|---|---|---|
| `deck-changed` | `{ id }` | the file watcher (`watch_deck`) | A relevant file in the watched presentation changed on disk (changes under `.studio/` and `*.tmp-write` are ignored). Debounced by 300 ms. |

## Custom URI scheme

`slide://localhost/<id>/<file>` (Windows: `http://slide.localhost/...`) serves files of a presentation to the sandboxed iframe. See [`architecture.md`](architecture.md#the-slide-protocol) for the `?mode=` variants and Range support.
