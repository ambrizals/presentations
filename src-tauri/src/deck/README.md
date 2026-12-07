# `deck/`: one presentation on disk

`domain/` is pure, `application/` holds the use cases, `infrastructure/` does the I/O. See [`../README.md`](../README.md) for the rules.

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers and the test modules. |
| `interface.rs` | Tauri commands: create, read/write, drafts, history/restore, meta, assets, media import. |
| `tests.rs` | Unit tests of the whole context (uses temp folders). |
| `test_support.rs` | `#[cfg(test)]` helpers other contexts reuse (`create_registered`). |

Sub-folders: [`domain/`](domain/README.md), [`application/`](application/README.md), [`infrastructure/`](infrastructure/README.md). Deleting a deck is deliberately not supported.
