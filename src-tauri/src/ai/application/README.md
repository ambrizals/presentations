# `ai/application/`: AI use cases

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `generate_reply.rs` | One chat turn: register job, read deck, stream, decide, apply, emit `Done` exactly once. Defines `AiEvent`. |
| `apply_reply.rs` | Validate, save assets, then write `index.html` with a snapshot. |
| `compact.rs` | Condense old conversation into a summary. |
| `settings.rs` | Read/save AI settings and the `has_key` view. |
