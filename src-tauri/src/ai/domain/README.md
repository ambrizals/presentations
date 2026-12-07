# `ai/domain/`: pure AI rules

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `provider.rs` | Presets, `Kind`, validated `AiSettings`, `Connection`. |
| `sse.rs` | Incremental SSE parser and per-API text extraction. |
| `reply.rs` | Parse a model reply (explanation, ```html, ```file:, ```meta) and validate it (`validate_reply`: truncation, permissions, html, meta) before use. |
| `modes.rs` | `AiMode` and `Permissions`: built-in Ask/Edit, custom-mode validation, `ensure_allowed`. |
| `prompt.rs` | System prompt, per-mode `directive`, `decide`, `build_messages`. |
| `compaction.rs` | Prompt and messages for condensing old conversation. |
| `completion.rs` | Non-stream response parsing, HTTP error -> code, model list filter. |
