# `src/composables/studio/deck/`: the open deck

| File | What it does |
|---|---|
| `useDeck.ts` | The `index.html`/`meta.json` buffer: load, debounced autosave (700 ms) or, with auto save off, an in-memory draft until `save()` (status `unsaved`), `ensureSaved()` before actions that read the file, conflict handling with external changes, in-memory undo/redo (`applyEdit`, with coalescing), `previewKey`/`savedKey` counters. |
| `useDeck.test.ts` | Unit tests for `useDeck` (saving, drafts, conflicts, undo/redo). |
| `useAutosave.ts` | The per-presentation auto save switch (`localStorage` `studio.autosave.<id>`, default on). |
