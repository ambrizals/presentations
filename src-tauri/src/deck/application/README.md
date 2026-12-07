# `deck/application/`: deck use cases

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `create.rs` | Create a new deck from the localized template. |
| `files.rs` | Read, write (with snapshot), drafts, restore, meta update. |
| `assets.rs` | Write AI assets and import media under `assets/`. |
| `history.rs` | List snapshots, newest first. |
