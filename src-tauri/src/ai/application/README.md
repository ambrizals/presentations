# `ai/application/`: AI use cases

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `generate_reply.rs` | One chat turn: register job, read deck, stream, decide, apply, emit `Done` exactly once. Defines `AiEvent`. |
| `apply_reply.rs` | Validate against the mode's permissions, save assets and meta, then write `index.html` with a snapshot; `apply_pending` / `discard_pending` for review-first replies. |
| `modes.rs` | List the AI modes (built-in + custom) and save the custom ones. |
| `compact.rs` | Condense old conversation into a summary. |
| `settings.rs` | Read/save AI settings and the `has_key` view. |
