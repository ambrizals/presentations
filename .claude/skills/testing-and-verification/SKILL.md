---
name: testing-and-verification
description: How to test and verify changes in Presentation Studio: pnpm test (Vitest), cargo test, pnpm build, repository-scanning tests, mocking Tauri in unit tests, and the Chrome DevTools end-to-end harness (tests/e2e) that runs the real Vue app against mocked Tauri commands. Use before claiming a change works, when writing tests, or when a UI behaviour must be verified without a desktop window.
---

# Testing and verification

## Commands

```bash
pnpm test                        # Vitest (node env): src/**/*.test.ts + tests/**/*.test.ts
pnpm build                       # vue-tsc (type-check, ES2020 target) + vite build
(cd src-tauri && cargo test)     # Rust unit tests
(cd src-tauri && cargo test live_kilo -- --ignored --nocapture)   # live AI tests (network)
```

All three must pass. `pnpm build` catches things tests do not (e.g. `Array.prototype.at` is unavailable in `src/` because of the ES2020 target).

## Writing tests

- Put logic in pure functions (`src/lib`) and test them directly. Vitest runs in **node**: no `window`; use `setTimeout` instead of `window.setTimeout` in code under test.
- Mock Tauri in unit tests:
  ```ts
  vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string, args: any) => { … } }));
  ```
  Use a **plain function**, not `vi.fn()`, if the mock must return a rejected promise: Vitest attaches handlers to `vi.fn` results and reports the rejection as unhandled.
- Tests that need Node modules (`node:fs`) or scan the repo go in `tests/` (outside the `vue-tsc` project).
- Rust: `#[cfg(test)]` next to the code with `tempfile::tempdir()`; cover traversal and symlink cases for anything that touches paths.
- Fixing a bug? Add a regression test (or a scanning test) in the same change.
- Repository guards that exist: `tests/i18n.test.ts`, `no-hardcoded-text.test.ts`, `errors-parity.test.ts`, `no-native-dialogs.test.ts`, `docs.test.ts`.

## UI verification without a desktop window: the e2e harness

`tests/e2e/` (see its `README.md`) runs the **real Vue app** (from `pnpm dev` on port 1420) in headless Chrome, with:
- `server.mjs`: emulates the Rust side: `/__api/<command>` for the commands and the `slide://` protocol (same bridge/editor/thumb scripts as Rust, read from the sources in `src-tauri/src/preview/`) on port 8099, over a temp copy of an example deck.
- `cdp.mjs`: a small Chrome DevTools Protocol driver (Node's built-in `WebSocket`): launch, evaluate, click, screenshot, dialogs; plus the `MOCK` script that fakes `window.__TAURI_INTERNALS__` (records every `invoke` in `window.__calls`, mocks dialogs and the AI channel).
- scenario files (`run-*.mjs`) that assert behaviour and take screenshots.

Typical flow: `pnpm dev` in one terminal, `node tests/e2e/server.mjs`, then `node tests/e2e/run-<scenario>.mjs`. Screenshots are written to a folder you pass in; **look at them** before reporting visual work as done.

Harness pitfalls we hit: an expression whose value is a never-resolving Promise hangs `Runtime.evaluate(awaitPromise)` (append `; 0`); CDP drags need `button: "left"` on moves; the plugin's `ask()` goes through `plugin:dialog|message` and returns the pressed **label**; stop test servers when done.

## What the harness cannot prove

Native macOS behaviour (title bar overlay, native dialogs, Keychain), the real `slide://` handler in WKWebView, and real provider calls. Say so explicitly in your report, and use the `#[ignore]` live tests or ask the user to run `pnpm tauri dev` for those.
