# `src/components/`: shared components

| File | What it does |
|---|---|
| `PresentationCard.vue` | A library card (thumbnail or initial, title, description, author/date). Clicking opens the Viewer; the hover "Edit" button opens the Studio. |
| `SettingsModal.vue` | The global settings dialog opened from the title bar: a left rail of tabs (**General**, **AI configuration**) and the active panel. State comes from `useSettingsModal`; Esc/backdrop closes it. To add a tab, add an id to `SettingsTab`, an entry in the tab list and a panel component. |

The Studio's own components are documented in [`studio/README.md`](studio/README.md).
