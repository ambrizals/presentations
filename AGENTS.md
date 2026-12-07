# AGENTS.md

Guidance for AI coding tools working in this repository (works with Claude Code, Cursor, Copilot, Kilo and others). Human-facing docs start at [`README.md`](README.md).

## What this project is

**Presentation Studio**: a Tauri v2 (Rust) + Vue 3 + TypeScript desktop app to create, edit and present slide decks that are plain HTML folders. Features: open any deck folder with a history of recent folders, fullscreen presenter, AI chat that writes/edits `index.html`, live preview, visual inspector, code editor, conversations (threads) with context compaction, English/Indonesian UI. No server, no account.

## Commands

```bash
pnpm install
pnpm tauri dev                 # run the full app (Rust + webview)
pnpm dev                       # frontend only (Tauri APIs unavailable in a plain browser)
pnpm test                      # Vitest: src/**/*.test.ts + tests/**/*.test.ts
pnpm build                     # vue-tsc type-check + vite build
(cd src-tauri && cargo test)   # Rust unit tests
(cd src-tauri && cargo test live_kilo -- --ignored --nocapture)   # live AI tests (network)
```

Before you finish a change: `pnpm build`, `pnpm test`, and `cargo test` must pass.

## Repository map

| Path | Contents | Docs |
|---|---|---|
| `src/views`, `src/components/{atoms,molecules,organisms}` | Vue UI (Atomic Design) | `src/components/README.md` and each folder's `README.md` |
| `src/composables/{studio,shared}` | State and logic grouped by page and domain: `studio/{deck,editor,ai}` (`useDeck`, `useDeckEditor`, `useAiChat`, `useThreads`, …), `shared/` for what several pages use | `src/composables/README.md` |
| `src/lib` | Pure helpers: source patching (`deckSource.ts`), validators (`styleProps.ts`), context budget, errors | `src/lib/README.md` |
| `src/i18n` | `vue-i18n` setup + `locales/{en,id}/*.json` | `docs/i18n.md` |
| `src-tauri/src` | Rust, one folder per bounded context with `domain/`, `application/`, `infrastructure/` and `interface.rs` (the Tauri commands): `deck`, `library`, `threads`, `viewer_state`, `settings`, `watcher`, `preview`, `ai`, `shared`; `lib.rs` is wiring only | `src-tauri/src/README.md`, `docs/ipc-commands.md` |
| `template/` | Starter deck/engine + `AUTHORING.md` (embedded in the AI prompt) | `template/README.md` |
| `tests/` | Repository-level tests and the e2e harness | `tests/README.md` |
| `docs/` | `architecture.md`, `ipc-commands.md`, `editing-pipeline.md`, `security.md`, `i18n.md`, `conventions.md` | |

## Hard rules (do not break)

1. **Never change the Tauri identifier** `com.presentation.ambrizals`.
2. **All user-visible text goes through i18n** (`t()` / `<i18n-t>`). Add every key to both `src/i18n/locales/en/` and `.../id/`, with identical `{placeholders}`. Never hard-code UI strings. (`tests/no-hardcoded-text.test.ts` enforces it.)
3. **No `window.confirm/alert/prompt`.** Use `confirmAction()` (`src/lib/dialog.ts`) and `await` it. Under Tauri `confirm` is async, so `if (!confirm())` always passes.
4. **`postMessage` payloads must be plain objects** (copy through JSON); Vue proxies cannot be cloned.
5. **`index.html` is the source of truth.** Change decks only through `applyOp` (`src/lib/deckSource.ts`) or the commands in `src-tauri/src/deck/interface.rs`; never re-serialize a DOM.
6. **Everything from the preview iframe is untrusted.** Validate on the host (`styleProps.ts`, `studio/editor/useDeckEditor.ts`); the iframe stays `sandbox="allow-scripts"` without `allow-same-origin`.
7. **API keys never reach the webview** (Rust makes provider calls; keys live in the OS Keychain).
8. **Rust errors are codes**: `AppError::new("scope.code")` with translations in `errors.json` for both languages (`tests/errors-parity.test.ts`). Do not return Indonesian/English sentences from Rust.
9. **Path safety:** every deck path goes through `deck_dir` (`deck/infrastructure/file_store.rs`) / `resolve` (`preview/infrastructure/files.rs`); writes use `atomic_write` (`shared/fs.rs`).
10. **Do not shadow the translation function:** no local variable named `t` where `useI18n().t` is used.
11. **Rust layering:** `domain/` is pure (no `tauri`, `reqwest`, `keyring`, `notify`, `std::fs`, no outer layer), `application/` never imports `interface`, and only `interface.rs` declares `#[tauri::command]` (`tests/architecture.test.ts`).
12. Add or update **tests and docs in the same change**: new commands go in `docs/ipc-commands.md` (tested), new files are listed in their folder's `README.md` (tested).

## Where do I change X?

| Task | Start here |
|---|---|
| New Tauri command | skill `tauri-ipc` |
| New/changed UI text or language | skill `i18n` |
| Visual editor behaviour (selection, styles, text editing) | `docs/editing-pipeline.md`, `useDeckEditor.ts`, `deckSource.ts`, `src-tauri/src/preview/assets/editor.js` |
| AI providers, prompts, streaming, compaction | skill `ai-providers`, `src-tauri/src/ai/`, `useAiChat.ts` |
| Rust structure (where a rule, use case or I/O belongs) | `src-tauri/src/README.md` |
| Deck format / what the AI may generate | skill `authoring-decks`, `template/AUTHORING.md`, `template/index.html` |
| How the pieces fit | skill `studio-architecture`, `docs/architecture.md` |
| Running/verifying changes in the UI | skill `testing-and-verification`, `tests/e2e/README.md` |

## Skills

Project skills are in `.claude/skills/<name>/SKILL.md`: `studio-architecture`, `authoring-decks`, `i18n`, `tauri-ipc`, `testing-and-verification`, `ai-providers`. Tools without skill support can read those files directly; they are plain Markdown.
