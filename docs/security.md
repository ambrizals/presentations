# Security model

Presentations and AI replies are **untrusted content**. The design keeps them from reaching anything outside their own folder, and keeps secrets out of the webview.

| Area | Measure | Where |
|---|---|---|
| Running a deck | The iframe is `sandbox="allow-scripts"` without `allow-same-origin`: an opaque origin with no access to the host, storage or cookies. | `PreviewPane.vue`, `ViewerView.vue`, `SlideThumb.vue` |
| Serving files | `slide://` canonicalizes every path and requires it to stay inside the one deck folder the id maps to (unknown ids are 404); rejects `..`, encoded `..` and symlinks that escape. | `preview/infrastructure/files.rs` (`resolve`) |
| Unsaved drafts | Auto-save-off drafts exist only in memory (≤ 2 MB, registered decks only, never written by `deck_draft_set`) and are served only for `index.html` at the deck root when the URL has `draft=1`; they get the same bridge/editor injection as the file. | `recent.rs` (`Decks`), `deck.rs` (`draft_set`), `protocol.rs` (`wants_draft`) |
| Messages from the iframe | Accepted only from the app's own iframe (`event.source`). Visual-editor messages are re-validated on the host: address shape, style/attribute allow-lists, sanitized text, and a check against the real source. | `usePresentationBridge.ts`, `useDeckEditor.ts`, `styleProps.ts`, `deckSource.ts` |
| Editor script | `editor.js` is injected only with `?mode=edit`; the Viewer never loads it. | `preview/domain/bridge.rs`, `preview/interface.rs` |
| Deck folders | A deck id is an opaque hash that only resolves through the `Decks` registry (never part of a path); every operation re-canonicalizes the registered folder, requires `index.html`, and checks containment (symlinked `assets/` or `.studio/threads` are refused). | `deck.rs` (`deck_dir`, `threads_dir`) and `recent.rs` (`Decks`) |
| AI-written files | Only `assets/**` with extensions `svg,css,js,json,txt`, ≤ 200 KB; the HTML must contain a slide and `</html>`, and a truncated reply never overwrites the file. | `deck/application/assets.rs` (`write_assets`), `ai/domain/reply.rs` (`validate_html`) |
| AI modes & permissions | A mode is resolved from its id in Rust (`ai_modes` store key); permissions are enforced in `apply_reply` for the whole reply before any write, so a model (or a custom mode's free-text instructions, which sit below the rules in the prompt) cannot widen them. `meta.json` from the AI must be a JSON object ≤ 20 KB. Held (`review_first`) replies live only in memory, are bound to the request id and re-validated on apply. | `ai/domain/modes.rs` (`ensure_allowed`), `ai/domain/reply.rs` (`validate_reply`), `ai/application/apply_reply.rs`, `ai/infrastructure/pending.rs` |
| Imported media | Extension allow-list, ≤ 50 MB, no symlinks, sanitized unique names, copied atomically into `assets/`. Inserted as `<img>`/`<video>`/`<audio>`, so SVG scripts do not run. | `deck/application/assets.rs` (`import_asset`) |
| API keys | Stored in the OS Keychain; never returned to the webview (`ai_get_settings` only says `has_key`). The HTTP calls to providers are made from Rust. | `ai/infrastructure/keychain.rs` |
| Provider URLs | Only `http`/`https`; the settings dialog warns about plain `http://` to non-local hosts. | `ai/domain/provider.rs` (`normalized`), `AiConfigPanel.vue` |
| Chat rendering | Replies are rendered as Markdown through DOMPurify; images, forms, iframes, styles and links are removed or made inert (links never navigate the webview). | `src/lib/markdown.ts` |
| Confirmations | Native dialogs via `confirmAction`; never `window.confirm` (the Tauri dialog plugin makes it async, so `if (!confirm())` would always pass). | `src/lib/dialog.ts` |
| Tauri capabilities | Only what the app needs: dialog, store, opener (reveal), window fullscreen/dragging. | `src-tauri/capabilities/default.json` |
| CSP | `frame-src slide: http://slide.localhost`, images from `slide:`, no remote origins. | `src-tauri/tauri.conf.json` |

## What a malicious deck can still do

Anything inside its sandbox: run scripts, draw, play its own media. A forged `edit:*` message can only change style/text/attributes of **its own** `index.html`, and only through the validators. The geometry message `edit:style` is further limited to `position` (`relative|static`), `left`, `top`, `width`, `height`, `rotate`, `flex` (`none`), `font-size`, `overflow` (`hidden|visible`), and to the element that is currently selected in the host. It cannot read other decks, the app state, the network, or the API keys.

## Privacy

Prompts and the current `index.html` are sent to the AI provider the user selected (the settings dialog says so). Nothing else leaves the machine.
