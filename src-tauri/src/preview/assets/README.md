# `preview/assets/`: scripts injected into the preview

Plain JavaScript, embedded with `include_str!` (edit, then rebuild). Not Rust.

| File | Responsibility |
|---|---|
| `editor-geom.js` | Pure geometry (`DeckGeom`: anchor-fixed resize incl. rotation, rotation angle, box-sizing conversion, snapping); unit-tested in `tests/editor-geom.test.ts`. |
| `flow-geom.js` | Pure flowchart connector geometry (`DeckFlow.edge`); `tests/flow-geom.test.ts` checks it equals `src/lib/flowchart.ts`. |
| `editor.js` | The visual-editor script injected **only** with `?mode=edit` (selection overlay, text editing, live apply, shortcuts). |
