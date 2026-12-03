# `src/components/studio/`: parts of the Studio

Layout: `ActivityBar` | side panel (`ChatPanel` or `SlideRail`) | `PreviewPane` (with the floating `InsertBar` dock over its stage) | tabs: `InspectorPanel` / code editors. Settings (`GeneralPanel`, `AiConfigPanel`) live in the global modal, not in the Studio.

## Panels and navigation

| File | What it does |
|---|---|
| `ActivityBar.vue` | VS Code-style icon bar choosing the side panel (AI assistant, slides); clicking the active icon collapses it. |
| `ChatPanel.vue` | AI assistant UI: thread menu, context meter, messages (Markdown, typing effect), summary divider, composer with provider/model pickers and Ask/Edit mode. Pure presentation: all state is passed in as props. |
| `ThreadMenu.vue` | Popover to switch, rename and delete conversations (threads). |
| `ContextMeter.vue` | Context-usage ring with a popover and the "Compact now" button. |
| `SlideRail.vue` | Slide list with live thumbnails: select, drag to reorder (pointer-based), duplicate, delete, add from layouts. |
| `SlideThumb.vue` | One lazily loaded `?mode=thumb` iframe scaled to the rail width; loads through `src/lib/thumbQueue.ts`. |

## Preview and editing

| File | What it does |
|---|---|
| `PreviewPane.vue` | The deck iframe (`sandbox="allow-scripts"`), the Edit/View switch, reload with the current slide kept, and `goto/post/setHash` exposed to the parent. Forwards `edit:*` messages only in Edit mode. |
| `InsertBar.vue` | Floating Dock-style bar at the bottom of the preview: icon-only buttons (tooltip + `aria-label`) to insert title, text, list, media and button. Rendered in `PreviewPane`'s `tools` slot inside the stage. |
| `InspectorPanel.vue` | The Design tab: Element and Theme sections for the selected element (including "Position & size": X/Y/W/H, rotation, layer, resets), built from the controls below. Emits intent events; never edits the source itself. |
| `CodeEditor.vue` | CodeMirror 6 wrapper (HTML/JSON), lazy-loaded; external value changes do not re-emit. |
| `HistoryDialog.vue` | Version history (snapshots) with restore. |

## Controls

| File | What it does |
|---|---|
| `MenuSelect.vue` | Menu/select built on a teleported, viewport-clamped popover (`field` variant for forms). |
| `ModelPicker.vue` | Searchable model menu used in the chat composer; free text allowed via "Use “…”". |
| `ModelCombobox.vue` | Searchable model input with a dropdown, used in the AI settings form. |
| `ColorField.vue` | Color input with theme swatches and hex field. |
| `NumberField.vue` | Stepper input with min/max/decimals. |
| `FontPicker.vue` | Font family picker over the system-font presets (`src/lib/fonts.ts`). |

## Settings panels (rendered inside `SettingsModal.vue`)

| File | What it does |
|---|---|
| `GeneralPanel.vue` | Language selection; applies immediately via `useLocale().setLocale`. |
| `AiConfigPanel.vue` | Provider, Base URL, model, API key (write-only), test connection, reload models, delete key. |

## Rules for this folder

- Use `useI18n()` for every string (templates are scanned by `tests/no-hardcoded-text.test.ts`).
- Popovers must teleport to `body` and position with `src/lib/floating.ts`.
- Components emit events and take props; deck editing logic is in `src/composables/useDeckEditor.ts` and `src/lib/deckSource.ts`.
