# Presentation Studio

A desktop app for creating, editing and presenting slide decks that are **plain HTML**. Describe a presentation to an AI, tweak it visually (fonts, colors, text, media, slide order) or edit the code, and present it fullscreen. No account, no server: decks are folders on your disk.

Built with **Tauri v2** (Rust) + **Vue 3** + TypeScript. UI languages: **English** and **Bahasa Indonesia** (Settings > General).

> **Bahasa Indonesia:** aplikasi desktop untuk membuat, mengedit, dan mempresentasikan slide berbasis HTML. Buat presentasi lewat prompt AI, ubah secara visual atau lewat kode, lalu tampilkan fullscreen. Ganti bahasa di Pengaturan > Umum. Panduan menulis deck dalam bahasa Indonesia: [`template/AUTHORING.id.md`](template/AUTHORING.id.md).

## Features

- **Any folder, with history**: open any folder that contains an `index.html` (a presentation is one folder), from anywhere on disk. Recently opened folders are listed on the Home screen and in a "Recent" menu in the Studio, so you can switch without closing anything.
- **Presenter**: fullscreen, keyboard/click navigation, branching with `data-goto`, animations, local media, persisted state (quiz scores, choices).
- **Studio**: AI chat (Ask or Edit mode, conversations per presentation, context compaction), live preview that refreshes on every change, slide thumbnails, visual inspector (font, size, color, alignment, theme variables, animations, images/video/audio), direct text editing, code editor (CodeMirror), version history and undo.
- **AI providers**: Anthropic, Kilo Code, OpenAI, OpenRouter, Ollama (local) or any OpenAI-compatible endpoint. API keys are stored in the OS Keychain and never reach the webview.

## Quick start

Requirements: Node 20.19+ or 22.12+ (developed on 24), pnpm, a stable Rust toolchain, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
pnpm install
pnpm tauri dev          # run the desktop app
```

1. **Open folder…** and pick a presentation folder (try `examples/belajar-variabel`), or create a new one.
2. Open **Settings** (gear in the title bar, or Cmd/Ctrl+`,`) > **AI configuration**, pick a provider and model. Kilo Code's free models work without a key.
3. **New presentation**, then describe what you want in the AI assistant.

```bash
pnpm test               # Vitest (unit + repository checks)
pnpm build              # type-check + bundle the frontend
(cd src-tauri && cargo test)   # Rust tests
pnpm tauri build        # produce an installer/bundle
```

## Repository map

| Path | What is there |
|---|---|
| [`src/`](src/README.md) | Vue frontend: views, components, composables, helpers, i18n. |
| [`src-tauri/`](src-tauri/README.md) | Rust backend in DDD bounded contexts (deck, library, preview, ai, …): `slide://` protocol, file operations, AI client, watcher. |
| [`template/`](template/README.md) | Starter deck, engine and the authoring guide (also embedded in the AI prompt). |
| [`examples/`](examples/README.md) | Sample presentations. |
| [`tests/`](tests/README.md) | Repository-level tests (i18n, docs, dialogs) and the end-to-end harness. |
| [`docs/`](docs/architecture.md) | Architecture, IPC commands, editing pipeline, security, i18n, conventions. |
| [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md), `.claude/skills/` | Guidance for AI coding tools working on this repository. |

## Documentation

- [Architecture](docs/architecture.md): how the pieces fit together.
- [IPC commands](docs/ipc-commands.md): every Tauri command, event and the error shape.
- [Visual editing pipeline](docs/editing-pipeline.md): how edits become text patches.
- [Security model](docs/security.md): sandboxing and validation.
- [Internationalization](docs/i18n.md): adding text and languages.
- [Conventions and gotchas](docs/conventions.md): read before contributing.
- [Writing decks](template/AUTHORING.md): the rules for presentations (HTML contract, `Deck` API).

## Recommended IDE setup

[VS Code](https://code.visualstudio.com/) with [Vue - Official](https://marketplace.visualstudio.com/items?itemName=Vue.volar), [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) and [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).
