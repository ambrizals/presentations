# `src/components/molecules/`: reusable widgets made of atoms

Self-contained, mid-size pieces: menus, popovers, cards, small forms. They take props, emit events and could be used on another page unchanged. See [`../README.md`](../README.md) for the levels and the import rules (molecules import atoms only).

| File | What it does |
|---|---|
| `PresentationCard.vue` | A history card (thumbnail or initial, title, description, author/date). Clicking opens the Viewer; hover actions: Edit (Studio), show in folder, remove from history. A `missing` folder renders as a muted card with only "remove from history". |
| `RecentMenu.vue` | "Recent" dropdown in the title bar: jump to another deck (the current one is saved first) or open another folder, without going back to the list. |
| `FontPicker.vue` | Font family picker over the system-font presets (`src/lib/fonts.ts`), built on `MenuSelect`. |
| `ViewSwitch.vue` | Design / AI segmented switch in the Studio title bar (tooltips show the Ctrl/Cmd+1 and +2 shortcuts). |
| `AiReport.vue` | The AI reply as a report in the AI view: warm summary, "what changed" list (added/updated/removed slides; clicking one emits `goto`) and next-step suggestion chips (emit `suggest`). Pure presentation of an `AiReport`. |
| `InsertBar.vue` | Floating Dock-style bar at the bottom of the preview: icon-only buttons (tooltip + `aria-label`) to insert title, text, list, media and button. Rendered in `PreviewPane`'s `tools` slot inside the stage. |
| `ContextMeter.vue` | Context-usage ring with a popover and the "Compact now" button. |
| `ThreadMenu.vue` | Popover to switch, rename and delete conversations (threads). |
| `ModelPicker.vue` | Searchable model menu used in the chat composer; free text allowed via "Use “…”". |
| `ModelCombobox.vue` | Searchable model input with a dropdown, used in the AI settings form. |
| `GeneralPanel.vue` | Language selection (a settings panel); applies immediately via `useLocale().setLocale`. |
