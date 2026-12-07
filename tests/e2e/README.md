# `tests/e2e/`: end-to-end harness (real Vue app in headless Chrome)

The Tauri window cannot be driven from a terminal, so this harness runs the **real Vue app** (served by `pnpm dev`) in headless Chrome and replaces the Rust side with a mock. It exercises real DOM, real iframes, real messages and real keyboard/mouse events.

```bash
pnpm test:e2e                  # all scenarios (starts pnpm dev and the mock server when they are not running)
pnpm test:e2e threads editor   # only scenarios whose file name matches
E2E_OUT=./shots pnpm test:e2e  # keep the screenshots (default: a temp folder)
```

Requirements: Google Chrome (set `CHROME_PATH` if it is not in the default location), free ports 1420 (Vite), 8099 (mock API) and 9333 (Chrome DevTools).

## Files

| File | Purpose |
|---|---|
| `run-all.mjs` | The runner: starts Vite and the mock server if needed, runs each `scenario-*.mjs` in its own process, summarizes `PASS`/`FAIL`/`ERROR` lines, exits non-zero on failure. |
| `server.mjs` | The mock backend on port 8099: `POST /__api/<command>` emulates the Tauri commands (in-memory data and history; temp copies of `examples/belajar-variabel` and `examples/kedua`), and `GET /<id>/<file>[?mode=edit\|thumb]` emulates `slide://` using the **real** bridge/editor/thumb scripts read from `src-tauri/src/preview/domain/bridge.rs` and `src-tauri/src/preview/assets/*.js`. Test-only commands: `__lib`, `__reset`, `__reset_prefs`, `__reset_deck`, `__set`, `__get`. |
| `cdp.mjs` | A minimal Chrome DevTools Protocol driver (Node's built-in `WebSocket`): `launch()` returns helpers (`eval`, `click`, `key`, `insertText`, `shot`, `logs`), and the exported `MOCK` script fakes `window.__TAURI_INTERNALS__` (records every `invoke` in `window.__calls`, answers dialogs with the pressed label (`window.__mock.choice` picks Save/Discard/Cancel for the three-button dialog), simulates the `ai_generate` channel). |
| `helpers.mjs` | Shared by scenarios: `api()` (call the mock server), `dir` (screenshot folder), `deckFile()` (read the `index.html` the app wrote); resets the mock state at import and **starts in Indonesian**, because most scenarios use Indonesian labels as selectors. `scenario-language.mjs` clears the saved language itself to test system-language detection. |
| `scenario-editor.mjs` | Visual editor: selection, style/font/color/alignment/animation changes reach the source, direct text editing, undo, theme, insert, slide add/duplicate/delete, View mode. |
| `scenario-drag.mjs` | Free move/resize/rotate: handles, drag writes `position: relative; left/top`, click without moving changes nothing, one gesture = one undo, X/Y/W/H/rotation fields, resets, arrow keys, Esc cancels, anchor-fixed resize from SE/NW, rotation with Shift, layers, snap to slide centre and Alt to disable, double-click still edits text. Uses `c.drag()` and `c.frameEval()` (runs code inside the cross-origin preview iframe through a CDP target session). |
| `scenario-flowchart.mjs` | Flowchart: the Diagram popover in the insert dock, shapes land in one `[data-flow]` wrapper with unique ids, animations are off in edit mode, connectors with labels (inline `polygon` heads, no `marker`), drag-to-connect from a node's dots (rubber band, empty space and same node create nothing), arrows move live while dragging a node without reloading the preview, the source gets the same path, removing a connection, deleting a node drops its connectors. |
| `scenario-layout.mjs` | Studio layout: activity bar, panel collapse and persistence, thumbnails, splitter drag limits. |
| `scenario-settings.mjs` | The settings modal on Home and Studio: contents, Esc, shortcut, saving provider updates the chat pickers, "Set up AI" banner. |
| `scenario-language.mjs` | Language: system detection (`id-ID`, `fr-FR`), switching, persistence, no raw translation keys on screen, both languages in the Studio. |
| `scenario-chat-cancel.mjs` | AI chat cancel and resend: Stop returns the prompt (and mode) to the textbox without an error bubble, editing then sending works, "Resend" re-sends the last prompt unchanged and replaces the old reply, earlier turns stay intact, Resend is hidden while busy. Uses `window.__mock.hold` (the mocked `ai_generate` hangs until `ai_cancel`). |
| `scenario-threads.mjs` | Conversations: create/switch/rename/delete, context meter, manual and automatic compaction, undo compaction, failure fallback, persistence. |
| `scenario-ai-modes.mjs` | AI modes: the "AI modes" settings tab (built-ins read only), creating a custom mode with permissions, the chat picker lists it and `ai_generate` receives its id, a review-first reply shows the Apply / Reject card (`window.__mock.done` overrides the `done` event), Reject discards without applying, Apply calls `ai_apply_pending`, deleting a mode drops the chat back to Edit. |
| `scenario-ai-view.mjs` | Studio views: the Design / AI switch in the title bar, AI view hides the activity bar, inspector/code pane and the preview Edit/View toggle, the chat stays mounted (draft survives), separate chat width, per-deck persistence across reload, Ctrl/Cmd+1 and +2, the Design layout and preview mode come back, and the AI-view reply report (summary, changed-slide list, next-step chips; Design keeps plain text). |
| `scenario-recent.mjs` | Deck history: open a folder from anywhere (`deck_open`), missing folders, switching decks from the Studio "Recent" menu without going Home, remove from history (with confirmation), create requires a location. |
| `scenario-autosave.mjs` | Per-presentation auto save: default on, off keeps edits in the in-memory draft (disk untouched, preview served with `?draft=1`), Save button and Ctrl+S, per-deck setting, Save/Discard/Cancel guard when leaving or switching decks, Present saves first, turning it back on saves, and the floating icon-only insert dock (position, tooltips, hover). |
| `scenario-dialogs.mjs` | Native confirmations: cancelling deletes nothing, confirming deletes exactly one (slides, conversations, viewer data reset). |

## Writing a scenario

Create `scenario-<name>.mjs`, import `launch, MOCK` from `./cdp.mjs` and `dir, api` from `./helpers.mjs`, open `http://localhost:1420/#/<route>` after `Page.addScriptToEvaluateOnNewDocument` with `MOCK`, and print one `PASS …` / `FAIL … :: detail` line per check (the runner counts them). Finish with a console-error check. Take screenshots and look at them.

## Pitfalls

- An expression whose value is a Promise that never resolves hangs `eval` (append `; 0`).
- CDP mouse drags need `button: "left"` on moves and still do not deliver intermediate `pointermove` events; dispatch synthetic `PointerEvent`s instead.
- `ask()` from the dialog plugin uses `plugin:dialog|message` and returns the **label** of the pressed button.
- Navigating between hash routes does not reload; use `Page.reload` (or `Page.navigate` with a different URL) when you change `localStorage` before the first render.

## What it cannot prove

Native macOS behaviour (overlay title bar, native dialogs, Keychain), the real Rust `slide://` handler inside WKWebView, and real AI providers. Cover those with Rust tests, the `#[ignore]` live tests and a manual `pnpm tauri dev` run.
