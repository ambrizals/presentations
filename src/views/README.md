# `src/views/`: route components

| File | Route | What it does |
|---|---|---|
| `HomeView.vue` | `/` | History grid with search, "Open folder…" (`deck_open`) and a "New presentation" dialog (title + location → `deck_create` with the UI language; the last location is remembered). Puts its actions in the title bar through `<Teleport to="#tb-actions">`. |
| `StudioView.vue` | `/studio/:id` | The editor shell. Owns the per-deck composables (`useDeck`, `useThreads`, `useAiChat`, `useDeckEditor`), the layout (activity bar, side panel, preview, Design/code tabs, resizable splitters), slide/insert/media actions and keyboard shortcuts (undo/redo). |
| `ViewerView.vue` | `/present/:id` | Fullscreen presenter: iframe on `slide://…`, auto-hiding controls, Esc to exit, "Reset data" with a native confirmation. Viewer state **is** persisted (`persist: true`). |

## Notes

- Views only arrange organisms from [`../components/organisms/`](../components/organisms/README.md) (plus molecules/atoms when needed); see [`../components/README.md`](../components/README.md).
- Import across folders with the `@/` alias (`@/lib/errors`); inside one folder use `./x`.
- `StudioView.vue` is the integration point of most features; logic that can be tested without a window belongs in `composables/` or `lib/`, not here.
- Studio state is persisted in the preview only in memory (`persist: false`), so testing a quiz in the Studio never pollutes the saved Viewer data.
- All text comes from i18n. Dialog titles/labels are passed to `confirmAction` from translated strings.
