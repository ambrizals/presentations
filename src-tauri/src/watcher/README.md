# `watcher/`: deck file watching

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers. |
| `domain.rs` | Which changes matter (ignores `.studio/` and temp files). |
| `infrastructure.rs` | The `notify` debouncer that emits `deck-changed`; `WatcherState`. |
| `interface.rs` | Tauri commands: `watch_deck`, `unwatch_deck`. |
