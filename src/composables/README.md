# `src/composables/`: state and logic

Composables with module-level state (singletons) and per-deck composables created by `StudioView`.

| File | Kind | What it does |
|---|---|---|
| `useRecent.ts` | singleton | Deck history (`recent_list`): open a folder (`deck_open`), remove from history (with confirmation), reveal in the file manager, folder picker. |
| `useAiConfig.ts` | singleton | Active AI provider/model, presets, model list, `needsSetup`; shared by the chat pickers and the settings modal. |
| `useSettingsModal.ts` | singleton | Open state and active tab of the settings modal (`openSettings(tab)`). |
| `useAutosave.ts` | per deck | The per-presentation auto save switch (`localStorage` `studio.autosave.<id>`, default on). |
| `useDeck.ts` | per deck | The `index.html`/`meta.json` buffer: load, debounced autosave (700 ms) or, with auto save off, an in-memory draft until `save()` (status `unsaved`), `ensureSaved()` before actions that read the file, conflict handling with external changes, in-memory undo/redo (`applyEdit`, with coalescing), `previewKey`/`savedKey` counters. |
| `useDeckEditor.ts` | per deck | Visual-editor logic: validates iframe messages, keeps the selection, runs `applyOp` and live-applies changes (`setStyle`, `setAttr`, `setTheme`, `moveEl`, `insertEl`, …). Posts plain-object messages only. |
| `usePresentationBridge.ts` | per iframe | Listens to messages from one iframe (state, exit, slide, `edit:*`) and answers state requests. Checks `event.source`. |
| `useThreads.ts` | per deck | Chat sessions stored in `.studio/threads/`: create/switch/rename/delete, debounced save, trimming, migration of the legacy `chat.json`. |
| `useAiChat.ts` | per deck | Sending messages (Ask/Edit), streaming with the typing effect, undo of AI changes, context accounting and compaction (manual and automatic). |

## Gotchas

- `useDeckEditor` and `useAiChat` take their dependencies as arguments (`deck`, `threads`, callbacks), which is what makes them unit-testable (`useDeckEditor.test.ts`, `useThreads.test.ts`).
- `useAiChat` uses `requestAnimationFrame` for the typing effect; tests that import it must stub it.
- Local variables must not be called `t` in files that import the translation function.
