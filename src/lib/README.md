# `src/lib/`: framework-free helpers

| File | What it does |
|---|---|
| `deckSource.ts` | Reads deck structure (`parseDeck`) and applies edits as text patches (`applyOp`, `check`, `countGotoTo`, `sanitizeInline`) using `parse5` source locations. See [`../../docs/editing-pipeline.md`](../../docs/editing-pipeline.md). |
| `flowchart.ts` | Flowchart helpers (pure): node snippets for the four shapes (terminal, process, decision, end state), the `[data-flow]` wrapper, and connector geometry (`edgeGeometry`, `edgeMarkup`). `deckSource.ts` uses it for the `flowAdd`/`flowConnect`/`flowDisconnect`/`flowSync` ops. |
| `styleProps.ts` | Validators and allow-lists for styles, attributes and theme values; `DeckSourceError`. |
| `errors.ts` | `errorText(e)`: turns Rust coded errors, `DeckSourceError`, `Error` or strings into translated text. |
| `slideLayouts.ts` | `slideLayouts()`: ready-made slide layouts (text from i18n at call time). |
| `mediaSnippets.ts` | Media extensions/kinds, `mediaSnippet(rel)`, and `blocks()` for inserted title/text/list/button. |
| `slideTitle.ts` | Display title of a slide (falls back to a translated "Slide N"). |
| `slideUrl.ts` | Builds `slide://localhost/<id>/<file>` URLs (Windows variant), with `?mode=` and `#hash`. |
| `context.ts` | Token estimate, context budget, trimming, and `planCompaction` for conversation compaction. |
| `slideDiff.ts` | `slideDiff(before, after)`: which slides were added, changed or removed between two versions of `index.html` (read only; matched by `id`, else title). Feeds the AI reply report and the review card. |
| `aiReport.ts` | `splitReply` / `buildReport`: turns an AI explanation into the report shown in the AI view: warm summary, an optional lead line and 1-4 next-step suggestions (the trailing bullet list), plus the slide changes. Falls back to plain text when the format does not match. |
| `chatTypes.ts` | Types for chat items, threads and summaries. |
| `threadTitle.ts` | Thread title tokens (`@untitled`, `@legacy`) and their translated display. |
| `time.ts` | `timeAgo` with `Intl.RelativeTimeFormat` in the active language. |
| `markdown.ts` | Markdown → sanitized HTML for chat replies (DOMPurify; links made inert). |
| `dialog.ts` | `confirmAction`: native confirmation that really waits for the answer and fails safe. |
| `floating.ts` | Viewport-clamped `position: fixed` placement for popovers. |
| `thumbQueue.ts` | Limits concurrent thumbnail iframe loads (two at a time). |
| `fonts.ts` | The system-font presets and `matchFont`. Labels come from `fonts.<id>` in i18n. |
| `color.ts` | `toHex` / `isHex` for color controls. |

## Rules

- No Vue component imports here; pure functions are easier to test (every file above with logic has a `*.test.ts`).
- Anything the user can see goes through `t()` from `src/i18n`, never a literal.
- `deckSource.ts` and `styleProps.ts` are security-relevant: every value coming from the iframe passes through them. Add a test for each new rule.
