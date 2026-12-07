# `threads/`: conversation storage per deck

Small context: one file per layer instead of folders.

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers and the test module. |
| `domain.rs` | Rules for thread payloads and ids. |
| `application.rs` | Legacy chat migration and thread CRUD. |
| `infrastructure.rs` | Where threads live in the deck folder (`.studio/chat.json`, `.studio/threads/`). |
| `interface.rs` | Tauri commands: `chat_load`, `chat_retire_legacy`, `thread_*`. |
| `tests.rs` | Unit tests of the context. |
