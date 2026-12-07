# `library/domain/`

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `presentation.rs` | What a deck says about itself (title, description, …) and the rules to derive it. |
| `recent.rs` | History entries, ordering (max 100), the stable deck id (FNV-1a of the canonical path). |
