# `viewer_state/`: the presenter's persistent state

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the modules. |
| `domain.rs` | Merging a key into a deck's state with size limits. |
| `store.rs` | The state store (`state.json`) keyed by deck id; `forget`/`rekey` are used when history entries are removed or re-keyed. |
| `interface.rs` | Tauri commands: `state_load`, `state_set`, `state_reset`. |
