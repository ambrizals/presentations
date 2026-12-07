# `shared/`: used by every context

No business rules, only small tools that several contexts need. It depends on no context.

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `error.rs` | `AppError { code, params }`: coded errors serialized as `{ code, params }` and translated in the frontend. `AppError::io` wraps raw system errors. |
| `fs.rs` | `atomic_write` (temp file + rename). |
| `clock.rs` | `now_ms` / `now_ms_wide`: wall-clock milliseconds. |
| `store.rs` | Names of the Tauri store files shared by several contexts. |
