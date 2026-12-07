# Conventions and gotchas

Read this before changing code. The hard rules are repeated in `AGENTS.md`.

## Hard rules

1. **Do not change the Tauri identifier** `com.presentation.ambrizals` (`src-tauri/tauri.conf.json`). It also names the Keychain service.
2. **All UI text goes through i18n** (`t()` / `<i18n-t>`); never hard-code strings in templates or logic. Add keys to both `en` and `id`. See [`i18n.md`](i18n.md).
3. **Never use `window.confirm`, `alert` or `prompt`.** The Tauri dialog plugin replaces `confirm` with an async function, so `if (!confirm(…))` always passes. Use `confirmAction()` from `src/lib/dialog.ts` and `await` it. A test fails the build if they appear.
4. **`postMessage` payloads must be plain objects.** Vue reactive proxies throw `DataCloneError`. Copy through JSON (see `useDeckEditor`).
5. **`index.html` is the source of truth** and is changed through `applyOp` in `src/lib/deckSource.ts` (text patches), never by re-serializing a DOM.
6. **Validate everything that comes from the iframe on the host side** (allow-lists in `styleProps.ts`). The iframe content is untrusted.
7. **API keys never go to the webview.** Provider HTTP calls are made from Rust.
8. **Rust errors are codes**, not sentences (`AppError::new("scope.code")`), with a translation in both languages.

## Frontend

- Imports: `@/` means `src/` (`vite.config.ts`, `vitest.config.ts`, `tsconfig.json`). Use it across folders (`@/lib/errors`), and `./x` inside the same folder. Components are organised by Atomic Design and composables by page/domain; see `src/components/README.md` and `src/composables/README.md`.
- Vue 3 `<script setup lang="ts">`, no Pinia. Shared state = module-level refs in a composable (`useRecent`, `useAiConfig`, `useSettingsModal`).
- Do not name a local variable `t` where you also use the translation function (`const { t } = useI18n()`); this shadowing bug has happened. Use `th`, `tv`, `meta`, …
- Teleported popovers (`MenuSelect`, `ModelPicker`, `ThreadMenu`, `ContextMeter`) render into `body` with `position: fixed` computed by `src/lib/floating.ts`, so they are never clipped by panel `overflow: hidden`.
- Cross-origin iframes swallow pointer events: while dragging a splitter, `StudioView` adds a `dragging` class that disables iframe pointer events.
- Active/primary buttons are **border-only** in the accent color with bold text (`button.primary`, `button.on`); no filled purple.
- TypeScript target is ES2020 for type-checking (`Array.prototype.at` is not available in `src/`).
- Do not put Node-only code (`node:fs`) in `src/`; tests that need it live in `tests/` (outside the `vue-tsc` project).

## Rust

- Rust is organised per bounded context (`domain/` pure rules, `application/` use cases, `infrastructure/` I/O, `interface.rs` commands); `lib.rs` only wires. Unit tests live in the context's `tests.rs`. Keep path handling behind `deck_dir` / `preview::infrastructure::files::resolve`. See `src-tauri/src/README.md`.
- Writes are atomic (`atomic_write`: temp file + rename). Do not write files directly.
- Network and keychain code is not unit-tested; there are `#[ignore]` live tests (`cargo test live_kilo -- --ignored`).

## Testing

- `pnpm test` (Vitest: `src/**/*.test.ts` and `tests/**/*.test.ts`), `cargo test` in `src-tauri/`, `pnpm build` (type-check + bundle).
- Prefer pure functions for logic so they can be tested without a window. For UI behaviour use the Chrome-based end-to-end harness in `tests/e2e/` (see its README).
- When you fix a bug, add a regression test (or a scanning test like `no-native-dialogs`) in the same change.

## Style

- Comments explain *why*. Existing comments are mostly Indonesian; write new ones in English.
- User-facing Indonesian wording is kept exactly as it was when moved into `locales/id/`.
- Keep modules small; split a file when it mixes unrelated concerns.
