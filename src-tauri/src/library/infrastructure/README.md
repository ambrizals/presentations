# `library/infrastructure/`

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `decks_registry.rs` | `Decks`: `id -> folder` registry plus in-memory drafts, managed by Tauri. |
| `presentation_reader.rs` | Reads a deck folder's metadata (`meta.json`, `<title>`, folder name). |
| `recent_store.rs` | The history list in the settings store (`recent_decks`). |
