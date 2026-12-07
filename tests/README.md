# `tests/`: repository-level tests

Unit tests live next to the code (`src/**/*.test.ts`, Rust `#[cfg(test)]`). This folder holds tests that scan the repository or need Node APIs, so they are kept outside the `vue-tsc` project. Vitest runs both (`vitest.config.ts`).

| File | Guards |
|---|---|
| `i18n.test.ts` | Locale files: same keys and `{placeholders}` in every language, no special characters, every `t('…')` key used in `src/` exists, no orphan keys. |
| `no-hardcoded-text.test.ts` | No static text in `.vue` templates (any language) and no Indonesian literals left in code. |
| `editor-geom.test.ts` | The pure geometry of the visual editor (`src-tauri/src/preview/assets/editor-geom.js`): anchor-fixed resize incl. rotation, aspect lock, rotation angle, box-sizing conversion, snapping. |
| `flow-geom.test.ts` | Parity: the live preview geometry (`src-tauri/src/preview/assets/flow-geom.js`) equals `edgeGeometry` in `src/lib/flowchart.ts`, which writes the source. |
| `errors-parity.test.ts` | Every Rust `AppError` code has an English and an Indonesian translation, and no stale translations remain. |
| `no-native-dialogs.test.ts` | `window.confirm/alert/prompt` are never used (use `confirmAction`). |
| `architecture.test.ts` | Layering rules: components follow Atomic Design import direction (atoms → molecules → organisms); composables are grouped per page and domain (`shared/` never imports a page, pages never import each other). |
| `docs.test.ts` | Documentation stays in sync: every Tauri command is in `docs/ipc-commands.md`, every source folder has a README that mentions each of its files, relative Markdown links resolve, and each skill has valid front matter. |

The Chrome-based end-to-end harness is in [`e2e/`](e2e/README.md) (`pnpm test:e2e`).

Run the Vitest suites: `pnpm test`. Rust: `cargo test` in `src-tauri/`. When you add a repository-wide rule, prefer a scanning test here so it cannot silently regress.
