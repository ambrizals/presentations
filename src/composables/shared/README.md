# `src/composables/shared/`: used by more than one page

A composable is here only because two or more pages (or the app shell and a page) use it. See [`../README.md`](../README.md) for the rules; `shared/` never imports a page folder.

| File | Kind | Used by | What it does |
|---|---|---|---|
| `useRecent.ts` | singleton | Home, title bar (`RecentMenu`, in the app shell) | Deck history (`recent_list`): open a folder (`deck_open`), remove from history (with confirmation), reveal in the file manager, folder picker. |
| `useAiModes.ts` | singleton | Studio (chat mode picker), global settings modal | AI modes (built-in Ask/Edit + custom): list, `saveCustom`, `permissionsOf`. Permissions are only mirrored here for display; Rust enforces them. |
| `useAiModes.test.ts` | – | – | Unit tests of `useAiModes`. |
| `useAiConfig.ts` | singleton | Studio (chat pickers), global settings modal | Active AI provider/model, presets, model list, `needsSetup`. |
| `useSettingsModal.ts` | singleton | App shell, Studio | Open state and active tab of the settings modal (`openSettings(tab)`). |
| `usePresentationBridge.ts` | per iframe | Studio preview, Viewer | Listens to messages from one iframe (state, exit, slide, `edit:*`) and answers state requests. Checks `event.source`. |
