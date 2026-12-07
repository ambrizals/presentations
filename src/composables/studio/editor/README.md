# `src/composables/studio/editor/`: the visual editor

| File | What it does |
|---|---|
| `useDeckEditor.ts` | Visual-editor logic: validates iframe messages, keeps the selection, runs `applyOp` and live-applies changes (`setStyle`, `setAttr`, `setTheme`, `moveEl`, `insertEl`, …), the text-scaling preference sent to the iframe. Posts plain-object messages only. It takes the deck as a `DeckHandle` argument, not an import. |
| `useDeckEditor.test.ts` | Unit tests for `useDeckEditor` (selection rules, validation, geometry gestures, shortcuts). |
