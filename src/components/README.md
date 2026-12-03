# `src/components/`: shared components

| File | What it does |
|---|---|
| `PresentationCard.vue` | A history card (thumbnail or initial, title, description, author/date). Clicking opens the Viewer; hover actions: Edit (Studio), show in folder, remove from history. A `missing` folder renders as a muted card with only "remove from history". |
| `RecentMenu.vue` | "Recent" dropdown in the Studio title bar: jump to another deck (the current one is saved first) or open another folder, without going back to the list. |
| `SettingsModal.vue` | The global settings dialog opened from the title bar: a left rail of tabs (**General**, **AI configuration**) and the active panel. State comes from `useSettingsModal`; Esc/backdrop closes it. To add a tab, add an id to `SettingsTab`, an entry in the tab list and a panel component. |

The Studio's own components are documented in [`studio/README.md`](studio/README.md).
