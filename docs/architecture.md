# Architecture

Presentation Studio is a desktop app (Tauri v2: Rust backend + Vue 3 webview) for creating, editing and presenting slide decks that are **plain HTML files**. AI can write the decks, and people can edit them visually or as code. There is no login and no server: everything lives in a folder the user chooses.

```
┌────────────────────────── Tauri window (webview, Vue 3) ──────────────────────────┐
│  Views: Home · Studio · Viewer            Settings modal (General, AI)            │
│                                                                                   │
│  ┌ Studio ───────────────────────────────────────────────────────────────────┐    │
│  │ Activity bar │ side panel (AI chat | slide rail) │ preview │ Design | code │    │
│  └─────────────────────────────────────────┬────────────────┬────────────────┘    │
│                          postMessage (validated)             │ invoke / Channel    │
│                                  │                           │                     │
│   ┌─ sandboxed <iframe> ─────────▼──────┐                    ▼                     │
│   │ the deck: slide://…/index.html      │      ┌──── Rust (src-tauri/src) ───────┐ │
│   │ + injected bridge (+ editor script) │◄─────│ preview  deck  library  threads │ │
│   └─────────────────────────────────────┘ file │ ai  watcher  settings (lib.rs)  │ │
│                                           reads └───────────────┬─────────────────┘ │
└──────────────────────────────────────────────────────────────────┼─────────────────┘
                                                                    ▼
                     any folder on disk / <deck>/{index.html, meta.json, assets/, .studio/}
                     app settings (settings.json, state.json) · OS Keychain (API keys)
```

## Source of truth

The Studio has two views (title bar switch, remembered per deck in `localStorage["studio.view"]`, Ctrl/Cmd+1 and +2): **Design** (editor) and **AI** (chat beside a large view-only preview). The chat stays mounted in both, so a running stream and the draft survive a switch. In the AI view a reply that changed the deck is shown as a report (warm summary, clickable list of added/updated/removed slides computed on the client from the before/after `index.html`, and next-step chips parsed from the trailing bullets of the explanation; the system prompt asks the model for exactly that shape).

`<deck>/index.html` on disk is the only source of truth. The AI, the code editor, the visual editor and any external editor all end up writing that file; the preview loads it from disk through the `slide://` protocol. Exception: with **Auto save turned off** for a presentation (Studio title bar, stored per deck in `localStorage`, default on), unsaved edits live only in an in-memory **draft** (`deck_draft_set`) that the Studio's preview and thumbnails read via `?draft=1`; nothing touches disk until Save (Cmd/Ctrl+S). The Viewer always reads the saved file, so presenting, running the AI and restoring history first ask to save. Before an AI or restore write, the previous content is snapshotted to `<deck>/.studio/history/` (30 kept; rapid manual autosaves are throttled to one snapshot per 30 s).

A deck is **one folder anywhere on disk** (there is no library folder). Opening a folder adds it to the history; the Home screen lists that history:

```
<any-folder>/
  index.html       required; slides are <section class="slide"> inside <div id="stage">
  meta.json        optional (title, description, author, date, thumbnail)
  assets/          images, video, audio, svg, css, js
  .studio/         app data (history, conversations)
    history/       snapshots  <timestamp>-<ai|manual|restore>.html
    threads/       index.json + <tid>.json (chat sessions)
```

App-wide data is in the Tauri store files `settings.json` (`recent_decks` = the deck history, `ai`, `language`; the old `library_path` is migrated into the history once and removed) and `state.json` (per-deck viewer state). API keys are in the OS Keychain only.

## The `slide://` protocol

`src-tauri/src/preview/` registers (handler in `interface.rs`) a custom scheme (`slide://localhost/<id>/<file>`, on Windows `http://slide.localhost/…`). The first segment is an opaque deck **id** (a hash of the canonical folder path), looked up in the `library::infrastructure::decks_registry::Decks` registry that Rust rebuilds from the history at startup; the rest is mapped to a file inside that deck folder with a hard containment check (canonicalize + `starts_with(deck)`, rejects `..`, `%2e%2e` and symlinks that escape), sets `Cache-Control: no-store`, and supports HTTP **Range** requests (needed for video/audio in WKWebView).

`index.html` is rewritten on the fly: a bridge script is injected right after `<head>`. The `?mode=` query chooses what is injected:

| Query | Used by | Injected |
|---|---|---|
| (none) | Viewer, "View" mode | Bridge only: persistent state (`window.deckState`), Esc → exit, slide-change reports, `deck:goto`. |
| `?mode=edit` | Studio preview in "Edit" mode | Bridge + `preview/assets/editor-geom.js` + `editor.js` (element selection, direct text editing, move/resize/rotate with snapping, live style updates). |
| `?mode=thumb` | Slide rail thumbnails | Inert variant: no messaging, animations/transitions off, media muted/stopped, pointer events off. |

Presentations are untrusted content, so the iframe uses `sandbox="allow-scripts"` **without** `allow-same-origin` (an opaque origin): it cannot touch the app, storage or network of the host.

## Host ↔ iframe messages

The host only accepts messages whose `event.source` is its own iframe (`src/composables/shared/usePresentationBridge.ts`).

| Direction | Message | Purpose |
|---|---|---|
| iframe → host | `state:load`, `state:set` | Persistent deck state (answered by `state:loaded`). In the Studio it lives in memory only. |
| iframe → host | `exit` | Esc pressed (Viewer returns to the list). |
| iframe → host | `slide` `{hash}` | The active slide changed (keeps the position across reloads, drives the slide rail). |
| iframe → host | `edit:ready`, `edit:select`, `edit:editing`, `edit:text`, `edit:key` | Visual editor events (Edit mode only). Treated as **untrusted**: validated and re-checked against the source. |
| host → iframe | `state:loaded` `{state}` | Initial state. |
| host → iframe | `deck:goto` `{hash}` | Jump to a slide (id or number). |
| host → iframe | `edit:apply`, `edit:theme`, `edit:reselect`, `edit:format`, `edit:blur` | Apply a validated change live, reselect after a reload, toggle B/I/U while typing, clear the selection. |

Messages must be **plain objects**: `postMessage` cannot clone Vue reactive proxies (`DataCloneError`). `useDeckEditor` copies every outgoing message through JSON for this reason.

## Frontend structure

- **Views** (`src/views/`): `HomeView` (deck history grid, open folder, new presentation), `StudioView` (the editor shell), `ViewerView` (fullscreen presenter). Routing is hash-based (`src/router.ts`).
- **Composables** (`src/composables/`): state and logic without UI, grouped by page and domain. `shared/` holds what several pages use: module-level singletons (`useRecent`, `useAiConfig`, `useSettingsModal`) and `usePresentationBridge`. `studio/{deck,editor,ai}/` holds the per-deck composables (`useDeck`, `useDeckEditor`, `useThreads`, `useAiChat`) that `StudioView` creates and wires together.
- **Lib** (`src/lib/`): framework-free helpers (source patching in `deckSource.ts`, validation in `styleProps.ts`, context budget in `context.ts`, …).
- **i18n** (`src/i18n/`): `vue-i18n` with English as the source language; see [`i18n.md`](i18n.md).

Window chrome: the title bar is custom (`App.vue`); pages teleport their title and actions into `#tb-title` / `#tb-actions`. On macOS the overlay title bar style is used.

## Backend structure

`src-tauri/src/lib.rs` only wires: plugins (dialog, store, opener), managed state (the `Decks` registry, watcher, AI jobs), the URI scheme, the startup migration, and every command by full path ([`ipc-commands.md`](ipc-commands.md)). The logic is split per bounded context, and each context into layers:

```
src-tauri/src/<context>/
  domain/          pure rules and data shapes (no I/O)
  application/     use cases (one function per user action)
  infrastructure/  disk, Keychain, HTTP, store, watcher
  interface.rs     #[tauri::command] functions: IPC args -> use case
```

Contexts: `deck` (one presentation on disk), `library` (history, `Decks` registry, opening), `threads` (conversation storage), `viewer_state`, `settings` (language), `watcher`, `preview` (`slide://` and the injected scripts), `ai` (providers, streaming, prompts, compaction), and `shared` (`AppError`, atomic writes). Small contexts use one file per layer. The layer rules are checked by `tests/architecture.test.ts`; details in [`../src-tauri/src/README.md`](../src-tauri/src/README.md).

## AI flow

1. `useAiChat.send` builds the history from the active thread (only messages after the summary, trimmed to the token budget; compacting first when above 90 %).
2. `ai_generate` (Rust) builds the system prompt (authoring guide + template + rules), appends the current `index.html` to the newest message, streams the reply over a `Channel`, then decides: a plain answer, or a change that is validated and written (`ai::decide` / `ai::apply_reply`).
3. The chat **mode** (built-in `ask`/`edit` or a custom one from Settings > AI modes) carries **permissions**: change slides (`index.html`), write `assets/`, change `meta.json`, review before applying. Rust resolves the mode id to its permissions (the webview never sends them). A mode with no change permission (Ask) never applies anything; otherwise the model decides question vs change, and a reply touching anything outside the permissions is rejected whole (`ai.permission_denied`). With *review first* the validated reply is held in `PendingStore` until `ai_apply_pending` / `ai_discard_pending`.
4. The frontend types the explanation into the chat while hiding the HTML block, then adopts the new HTML (preview reload, undo entry, snapshot for "Undo").

See [`editing-pipeline.md`](editing-pipeline.md) for the visual editor and [`security.md`](security.md) for the trust model.
