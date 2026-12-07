# `src-tauri/`: Tauri v2 backend (Rust)

| Path | Purpose |
|---|---|
| `src/` | The Rust code: see [`src/README.md`](src/README.md). |
| `Cargo.toml` | Crate `tauri-app` (lib `tauri_app_lib`). Main dependencies: `tauri` 2, `tauri-plugin-{dialog,store,opener}`, `reqwest` (rustls, streaming), `url`, `keyring`, `notify` + `notify-debouncer-mini`, `futures-util`, `mime_guess`, `percent-encoding`. |
| `tauri.conf.json` | App config: **identifier `com.presentation.ambrizals` (do not change)**, window (overlay title bar on macOS, `trafficLightPosition`), CSP (`frame-src slide:`), bundle icons. |
| `capabilities/default.json` | Permissions for the `main` window: `core:default`, window fullscreen and dragging, `dialog:default`, `store:default`, `opener:allow-reveal-item-in-dir`. Add a permission here when a new plugin API is used from JS. |
| `build.rs` | Standard `tauri_build::build()`. |

## Commands

```bash
cargo test                                  # unit tests (from this folder)
cargo test live_kilo -- --ignored --nocapture   # live network tests (Kilo gateway, no key needed for free models)
pnpm tauri dev                              # run the whole app (from the repo root)
pnpm tauri build                            # bundle
```

## Embedded files

The template and the authoring guide are compiled into the binary with `include_str!` (`template/index.html`, `template/meta.json`, `template/strings.json`, `template/AUTHORING.md`). Editing them requires a rebuild; the injected scripts in `src/preview/assets/` are embedded the same way.

## Security notes

Capabilities are deliberately minimal and the CSP allows no remote origins; API keys live in the OS Keychain. Read [`../docs/security.md`](../docs/security.md) before widening anything.
