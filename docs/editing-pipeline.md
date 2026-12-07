# Visual editing pipeline

The Studio lets people change a deck without writing code: click an element, change its style, type directly, insert media, reorder slides. All of it is applied as **text patches on `index.html`** (never by re-serializing the DOM), so formatting, comments and scripts written by an AI stay intact.

Code: `src/lib/deckSource.ts` (patching), `src/lib/styleProps.ts` (validation), `src/composables/studio/editor/useDeckEditor.ts` (selection + actions), `src/composables/studio/deck/useDeck.ts` (buffer, autosave or manual save with an in-memory draft, undo), `src-tauri/src/editor.js` (runs inside the preview iframe).

## Addressing

An element is addressed by `{ slide, path }`: the index of the slide (elements with class `slide`, in document order) and the child-element indices from that slide. Both the browser and `parse5` implement the HTML5 parsing algorithm, so the trees match, including implied elements. An empty `path` addresses the slide itself.

`check(html, { slide, path, tag, text })` verifies that what the iframe reports is really in the source. If not (the element was created by a script, or its text was changed by one), the element is flagged as **script-generated**: the inspector shows a message and refuses to edit it.

## Operations (`applyOp`)

Pure functions `applyOp(html, op) → { html, selection }` using source offsets from `parse5` (`sourceCodeLocationInfo`) and string splicing:

| Op | Effect |
|---|---|
| `style` | Merge declarations into the element's `style` attribute (custom properties such as `--delay` are preserved; an empty result removes the attribute). |
| `attr` | Set/remove an allow-listed attribute (`src` only under `assets/`, `alt`, `data-anim`, `data-goto`, and boolean media attributes). |
| `text` | Replace inner content with sanitized inline HTML (`b`, `strong`, `i`, `em`, `u`, `br`). Refuses elements that contain other elements. |
| `remove`, `move`, `duplicate`, `insert` | Structural edits inside a slide (duplicates drop `id` attributes to avoid collisions). |
| `slide-add`, `slide-dup`, `slide-del`, `slide-move` | Slide-level edits (a deck always keeps at least one slide). |
| `theme` | Change an existing `--variable` inside `:root`. |
| `flowAdd`, `flowConnect`, `flowDisconnect`, `flowSync` | Flowchart edits, see [Flowcharts](#flowcharts). |

Every value is validated on the **host side** (`validateStyle`, `validateAttr`, `validateThemeValue`): property allow-list, safe value patterns, no `url()`, `;`, braces or `expression`. Errors are `DeckSourceError` objects with a `code` (category) and `messageKey`/`params` (translated by `errorText`).

## Live apply vs reload

- **Style, attribute, theme and text edits** are written to the buffer with `deck.applyEdit(next, false, coalesceKey)` and applied to the iframe immediately with `edit:apply` / `edit:theme` (no reload, no flicker). With auto save on, the file is written after 700 ms; with it off, the buffer goes to the in-memory draft instead (300 ms) and waits for Save. Either way the preview is **not** reloaded for these edits. Cmd/Ctrl+S works everywhere, including inside the preview iframe (`editor.js` posts `edit:key` `save`).
- **Structural edits** (insert, remove, move, duplicate, slides) use `applyEdit(next, true)`: saved immediately and the preview reloads at the same slide. The new selection is remembered and re-sent as `edit:reselect` once the iframe reports `edit:ready`.
- Rapid changes of the same control (sliders, steppers) share a coalesce key, so they count as one undo step.

## Undo, redo, history

`useDeck` keeps an in-memory stack (50 steps) for visual edits (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z). It is cleared when the file is replaced from outside (AI, restore, external edit). Separately, `.studio/history/` snapshots back the "History" dialog and the chat's per-reply "Undo".

## Moving, resizing, rotating, layers

Every selectable element except the slide can be moved, resized and rotated directly in the preview, or from the Inspector's "Position & size" section. Nothing is re-laid out: the source only gets inline styles, so flex/grid decks written by the AI keep working.

| Gesture | What is written to the element's `style` |
|---|---|
| Move (drag body, arrow keys 1 px / Shift 10 px) | `position: relative; left: Xpx; top: Ypx` (stage pixels, 1920×1080; the element keeps its slot in the flow) |
| Resize text with a corner handle (Inspector option "Scale text when resizing", on by default, stored in `localStorage` as `studio.textScale` and sent to the iframe as `edit:prefs`; when off, text resizes freely like any box: `width`/`height`, font unchanged, and `overflow: hidden` so text that does not fit the box is clipped; Reset size removes it) | scales `font-size` and sets `width` (ratio locked), removes `height`, so the text fills the selection |
| Resize text with a top/bottom handle | keeps `width`, searches the `font-size` whose reflowed text height equals the dragged height, removes `height` (left/right handles only change the width and let the text reflow) |
| Resize (8 handles; Shift = lock ratio, images/video lock by default and Shift unlocks) | `width`/`height` in px (converted for `box-sizing`), `left`/`top` so the opposite corner stays fixed (also when rotated), `flex: none` in a flex parent |
| Rotate (handle on top; Shift = 15° steps) | `rotate: Ndeg` (the CSS `rotate` property, not `transform`, because `data-anim` keyframes use `transform`) |
| Layer (front/forward/backward/back) | `z-index`, plus `position: relative` when the element was static |
| Reset position / size | removes `left/top/rotate/z-index/position` or `width/height/flex` |

How it flows: `editor.js` (iframe) handles the pointer, applies the style live on the element and measures real positions (so layouts that re-centre a resized box are compensated), draws snap guides (slide edges/centre and other elements, ~6 screen px, Alt disables) and, on release, sends **one** `edit:style {slide, path, style, nudge?}`. The pure maths lives in `src-tauri/src/editor-geom.js` (`DeckGeom`, unit-tested). `useDeckEditor.ts` accepts the message only for the current selection, only for the geometry keys (`position left top width height rotate flex`), and runs the normal `style` op, so `styleProps.ts` validates every value (px/deg only, ±9999, `position` only `relative|static`, no `calc()`/`var()`). A gesture is one undo step (arrow-key nudges coalesce). If the host refuses (script-generated element, invalid value) it posts `edit:revert` and the iframe restores the style it had before the gesture. Esc cancels a drag in progress.

## Flowcharts

The insert dock's **Diagram** button adds flowchart shapes (start/end, process, decision, end state). A diagram is static markup, never script output (`src/lib/flowchart.ts`):

```html
<div data-flow style="position: relative; width: 1640px; height: 620px">
  <svg data-flow-edges ...><g data-from="n1" data-to="n2" data-label="Yes" data-stroke="#1f2937"><path/><polygon/><text/></g></svg>
  <div data-node="n1" data-shape="process" style="position: absolute; left: 40px; top: 40px; width: 240px; height: 100px; ...">Label</div>
</div>
```

- Nodes are plain `div`s, so text editing, colours, resizing and the inspector work as for any element. Arrowheads are inline `polygon`s (the validators forbid `url()`, so no `marker`).
- **Connectors are derived**: `applyOp` re-runs `flowSync` after any node `style` change of `left/top/width/height`, `remove`, `duplicate` or `move`. It recomputes every `<g>` from the node boxes, drops connectors whose node is gone and gives duplicated nodes a new `data-node` id. Connectors are created and removed with `flowConnect` / `flowDisconnect` (inspector "Connections"), which validate ids and the `#hex` colour.
- **Exception to "never `absolute`"**: `editor.js` lets a node move/resize when its parent is `[data-flow]` (`isFlowNode`), because the container is the coordinate space. Values written are still only `left/top/width/height` px through `validateStyle`. Nodes cannot be rotated (connectors assume upright boxes).
- **Arrows move live.** While a node is dragged, resized, nudged or changed from the inspector, `editor.js` recomputes the connectors in the preview with `DeckFlow.edge` (`src-tauri/src/flow-geom.js`); the source is rewritten by `flowSync` with `edgeGeometry` (`src/lib/flowchart.ts`). `tests/flow-geom.test.ts` asserts both produce identical output, so no preview reload is needed after a gesture.
- **Draw an arrow by dragging.** A selected node shows four connection dots; dragging one onto another node of the same diagram posts `edit:connect {from, to}` (both addresses). The host reads the node ids from the **source** (`readFlow`), checks both nodes belong to the same `[data-flow]` and differ, then runs `flowConnect`. Dropping on empty space, on the same node, or pressing Esc creates nothing. Connecting is structural, so it reloads the preview once.
- **No animations in edit mode.** `editor.js` injects `animation: none; transition: none` for the whole document, so elements show their final state and reloads never replay entrance animations. The viewer and presenter are unaffected.
- The decision shape uses `clip-path`, so it has a fill colour but no outline.

## Preview modes

"Edit" loads the iframe with `?mode=edit` (selection, direct text editing). "View" loads the normal deck so quizzes and buttons can be tested. Thumbnails in the slide rail use `?mode=thumb` iframes that are loaded lazily (two at a time, via `src/lib/thumbQueue.ts`).

## Limits

- Elements generated by scripts at runtime cannot be edited visually (by design).
- Elements positioned by the author's CSS with `position: absolute|fixed|sticky` cannot be moved, resized or rotated by hand (their handles are hidden); `display: inline` elements can only be moved. Elements that use `right`/`bottom` offsets keep them; the editor only writes `left`/`top`.
- Rotation of an ancestor is not taken into account when drawing the selection box of a child.
- Fonts are system fonts only (`src/lib/fonts.ts`), so decks stay offline.
