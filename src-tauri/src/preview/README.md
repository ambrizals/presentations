# `preview/`: the `slide://` protocol

Serves a deck folder to the sandboxed iframe and injects the bridge/editor scripts. See [`../../../docs/editing-pipeline.md`](../../../docs/editing-pipeline.md).

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers and the test module. |
| `interface.rs` | The URI-scheme handler (`handle`), registered in `lib.rs`. |
| `tests.rs` | Unit tests (URL parsing, ranges, bridge injection, path containment). |

Sub-folders: [`domain/`](domain/README.md), [`infrastructure/`](infrastructure/README.md), [`assets/`](assets/README.md).
