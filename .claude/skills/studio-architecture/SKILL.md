---
name: studio-architecture
description: Explains how Presentation Studio (Tauri v2 + Vue 3 deck editor) fits together: webview, Rust backend, the slide:// protocol, the sandboxed preview iframe, the source-of-truth index.html, and where each feature lives. Use when starting work on this repo, locating the code for a feature, or tracing data flow between the UI, Rust and the iframe.
---

# Studio architecture

Read `docs/architecture.md` for the diagram. Essentials:

## Layers

- **Webview (Vue)**: `src/views/*` (Home, Studio, Viewer) → components (`src/components/studio/*`) → composables (`src/composables/*`) → pure helpers (`src/lib/*`). Routing is hash-based.
- **Rust**: `src-tauri/src/lib.rs` registers commands; logic is in `deck.rs`, `ai.rs`, `protocol.rs`, `recent.rs`, `library.rs`, `state.rs`, `watcher.rs`; errors are `AppError` codes (`error.rs`).
- **Preview iframe**: loads `slide://localhost/<deck-id>/index.html` (Windows: `http://slide.localhost/...`) with `sandbox="allow-scripts"`. Rust injects a bridge script after `<head>`; `?mode=edit` also injects `editor-geom.js` + `editor.js`; `?mode=thumb` injects an inert variant.

## Source of truth

`<any folder>/index.html` (a deck is one folder; the frontend only knows an opaque id resolved by `recent::Decks`). AI, code editor, visual editor and external editors all write that file; the preview reloads from disk. Snapshots go to `.studio/history/`, conversations to `.studio/threads/`.

## Feature map

| Feature | Files |
|---|---|
| Deck history, open folder, create deck | `HomeView.vue`, `RecentMenu.vue`, `useRecent.ts`, `recent.rs`, `deck::create` |
| Presenter + persisted deck state | `ViewerView.vue`, `usePresentationBridge.ts`, `state.rs`, `protocol.rs` (BRIDGE) |
| Studio shell, layout, shortcuts | `StudioView.vue`, `ActivityBar.vue` |
| Buffer, autosave (per deck) / manual save + draft, undo | `useDeck.ts`, `useAutosave.ts` |
| Visual editor | `useDeckEditor.ts`, `deckSource.ts`, `styleProps.ts`, `InspectorPanel.vue`, `src-tauri/src/editor.js` + `editor-geom.js` (pure geometry, `tests/editor-geom.test.ts`) |
| Slide rail + thumbnails | `SlideRail.vue`, `SlideThumb.vue`, `thumbQueue.ts`, `protocol.rs` (thumb mode) |
| AI chat, threads, compaction | `ChatPanel.vue`, `useAiChat.ts`, `useThreads.ts`, `context.ts`, `ai.rs`, `deck.rs` (threads) |
| Settings modal, language | `SettingsModal.vue`, `GeneralPanel.vue`, `AiConfigPanel.vue`, `src/i18n/*`, `lib.rs` (`app_*_language`) |

## Message protocol (host ↔ iframe)

iframe → host: `state:load`, `state:set`, `exit`, `slide`, `edit:ready|select|editing|text|key`. host → iframe: `state:loaded`, `deck:goto`, `edit:apply|theme|reselect|format|blur`. The host accepts only messages from its own iframe and treats `edit:*` as untrusted. Outgoing messages must be plain objects (JSON copy).

## Invariants to keep in mind

Edit decks through `applyOp` only; validate iframe data on the host; never expose API keys to the webview; all UI text via i18n; no `window.confirm`. Full list: `AGENTS.md` and `docs/conventions.md`.
