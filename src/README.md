# `src/`: frontend (Vue 3 + TypeScript + Vite)

The webview side of Presentation Studio. It never touches the file system directly: it calls Rust commands ([`../docs/ipc-commands.md`](../docs/ipc-commands.md)) and shows decks in sandboxed iframes served over `slide://`.

| Path | Purpose |
|---|---|
| `main.ts` | Entry point. Loads the UI language first (`initLocale`), then mounts the app with the router and i18n. |
| `App.vue` | App shell: custom title bar (back button, teleport targets `#tb-title` / `#tb-actions`, settings button), `<RouterView>`, the settings modal, and the Cmd/Ctrl+`,` shortcut. |
| `router.ts` | Hash router: `/` (home), `/studio/:id`, `/present/:id`. |
| `style.css` | Global design tokens (colors, light/dark), base elements, shared classes (`.modal-bg`, `.sidehead`, `.titlebar`, Studio grid). |
| `vite-env.d.ts` | Vite client types. |
| [`views/`](views/README.md) | One component per route. |
| [`components/`](components/README.md) | Vue components in Atomic Design levels: [`atoms/`](components/atoms/README.md), [`molecules/`](components/molecules/README.md), [`organisms/`](components/organisms/README.md). |
| [`composables/`](composables/README.md) | State and logic without UI. |
| [`lib/`](lib/README.md) | Framework-free helpers (source patching, validation, context budget, …). |
| [`i18n/`](i18n/README.md) | Translations and language handling. |

## Run and test

```bash
pnpm dev          # Vite only (port 1420; Tauri APIs are unavailable in a plain browser)
pnpm tauri dev    # the full desktop app
pnpm test         # Vitest (src/**/*.test.ts and tests/**/*.test.ts)
pnpm build        # type-check (vue-tsc) + production bundle
```

## Conventions

See [`../docs/conventions.md`](../docs/conventions.md): i18n for all text, `confirmAction` instead of `window.confirm`, plain objects for `postMessage`, no shadowing of the `t` function.
