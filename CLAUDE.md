@AGENTS.md

# Claude Code notes

- Project skills live in `.claude/skills/` and load on demand. Use `studio-architecture` first when you are new to the codebase, `tauri-ipc` before adding a command, `i18n` before touching any UI text, `testing-and-verification` before claiming a UI change works.
- This app cannot be driven from the terminal. To verify UI behaviour use the Chrome-based end-to-end harness in `tests/e2e/` (it serves the real Vue app against mocked Tauri commands); do not claim a UI change works from unit tests alone.
- The user-facing language of this project's maintainers is Indonesian, while code, docs and commit messages are English. Keep Indonesian user-facing wording exactly as it is in `src/i18n/locales/id/`.
- Auto-generated and local folders are not source: `dist/`, `node_modules/`, `src-tauri/target/`, `src-tauri/gen/`.
