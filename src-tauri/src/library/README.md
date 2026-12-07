# `library/`: history, registry and opening decks

`domain/` is pure, `application/` holds the use cases, `infrastructure/` does the I/O. See [`../README.md`](../README.md) for the rules.

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers and the test module. |
| `interface.rs` | Tauri commands: `deck_open`, `recent_list`, `recent_remove`. |
| `tests.rs` | Unit tests of the context. |

Sub-folders: [`domain/`](domain/README.md), [`application/`](application/README.md), [`infrastructure/`](infrastructure/README.md).
