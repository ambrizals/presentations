# `ai/`: the AI assistant

`domain/` is pure, `application/` holds the use cases, `infrastructure/` does the I/O. See [`../README.md`](../README.md) for the rules.

The main use case is `generate_reply` (one chat turn). API keys live in the OS Keychain and never reach the webview. See the `ai-providers` skill.

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers and the test module. |
| `interface.rs` | Tauri commands: `ai_presets`, `ai_get_settings`, `ai_has_key`, `ai_set_settings`, `ai_set_key`, `ai_clear_key`, `ai_test`, `ai_list_models`, `ai_generate`, `ai_cancel`, `ai_compact`, `ai_modes_get`, `ai_modes_set`, `ai_apply_pending`, `ai_discard_pending`. |
| `tests.rs` | Unit tests of the context; three `#[ignore]` live tests need the network. |

Sub-folders: [`domain/`](domain/README.md), [`application/`](application/README.md), [`infrastructure/`](infrastructure/README.md).
