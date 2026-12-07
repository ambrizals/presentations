# `ai/domain/`: pure AI rules

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `provider.rs` | Presets, `Kind`, validated `AiSettings`, `Connection`. |
| `sse.rs` | Incremental SSE parser and per-API text extraction. |
| `reply.rs` | Parse a model reply (explanation, ```html, ```file:) and validate it before use. |
| `prompt.rs` | System prompt, Ask/Edit `Mode`, `decide`, `build_messages`. |
| `compaction.rs` | Prompt and messages for condensing old conversation. |
| `completion.rs` | Non-stream response parsing, HTTP error -> code, model list filter. |
