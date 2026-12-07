---
name: ai-providers
description: How the AI side of Presentation Studio works: provider presets (Anthropic, Kilo Code, OpenAI, OpenRouter, Ollama, custom), streaming/SSE parsing, the system prompt and Ask/Edit modes, reply validation and applying changes, model listing, conversation context budget and compaction. Use when adding a provider, changing prompts or reply handling, debugging AI responses, or touching context/compaction.
---

# AI providers and flow

Code: `src-tauri/src/ai/` (backend: `domain/` rules, `application/generate_reply.rs` as the main use case, `infrastructure/provider_client.rs` for HTTP, `interface.rs` for commands), `src/composables/studio/ai/useAiChat.ts` and `src/composables/shared/useAiConfig.ts` (frontend), `src/lib/context.ts`. Commands: see `docs/ipc-commands.md#ai`.

## Providers

`PRESETS` in `ai/domain/provider.rs` define id, label, default Base URL, default model, whether a key is required, and a fallback model list. Two protocols exist: `Kind::Anthropic` (`/v1/messages`, `x-api-key`) and `Kind::OpenAi` (`/chat/completions`, `Bearer`, used by OpenAI, Kilo Code, OpenRouter, Ollama, custom).

**Add a preset:** add an entry to `PRESETS` (and bump the array length), put its default model in `models` (a test checks it), and nothing else is required in the UI (the settings form and chat pickers read `ai_presets`). Kilo's gateway needs no key for free models (`key_required: false`).

Keys: `keyring` entry service `com.presentation.ambrizals`, user `ai:<provider>`. Settings (provider/base_url/model) are in the Tauri store `settings.json` under `ai`. Per-provider last model/base URL is remembered by the frontend (`useAiConfig`).

## Streaming

`stream_chat` posts with `stream: true`, parses Server-Sent Events with the incremental `SseParser` (safe against split chunks and UTF-8), and maps events to `Item::{Text, Stop, Fail}` with `extract(kind, event)`. Idle timeout 2 minutes. `ai_generate` forwards `delta` events over a `Channel`.

## Prompt and modes

`system_prompt(lang)` = rules (intent detection, output format) + `template/AUTHORING.md` + `template/index.html`. `build_messages(history, prompt, current_html, mode, summary)` appends the current `index.html` and a `MODE:` directive to the **newest** message.

- **Ask**: never applies anything; the whole reply is shown as text (`decide`).
- **Edit**: the model decides. A reply with an ```` ```html ```` block (plus optional ```` ```file:assets/x.svg ```` blocks) is validated (`validate_html`: not truncated, has a slide and `</html>`) and written (`apply_reply`, which snapshots first). Anything else is a plain answer. Truncated/invalid replies never overwrite the file.

## Context budget and compaction

History sent = messages after `summary.upto`, trimmed to `CONTEXT_BUDGET` (24 000 tokens, estimate = chars/4). Above 90 % `useAiChat.ensureBudget` compacts first: `ai_compact` summarizes older turns (cumulative with the previous summary) and keeps the last 4 messages verbatim; originals stay in the thread and the compaction can be undone. If compaction fails, a notice is shown and only the trimmed history is sent. The summary is passed as the `summary` argument and embedded in the newest user message (roles stay alternating).

## Tests

- Unit: SSE parsing, `extract`, `parse_reply`, `validate_html`, `apply_reply`, `build_messages`, `compact_messages`, `parse_completion`, `friendly_error` (in `ai/tests.rs`).
- Live (network, `#[ignore]`): `cargo test live_kilo_end_to_end|live_kilo_intent|live_kilo_compact -- --ignored --nocapture`.
- Frontend: `src/lib/context.test.ts`, `useThreads.test.ts`; the e2e harness mocks `ai_generate`/`ai_compact`.

## Gotchas

- Errors are `AppError` codes (`ai.http_*`, `ai.provider_error`, …) with provider text in `detail`; add translations when adding codes.
- `max_tokens` differs: 32 000 for Anthropic, 16 000 for OpenAI-compatible; OpenAI proper uses `max_completion_tokens`.
- Reasoning models may stream `reasoning_content` deltas; only `content` is used.
- The UI language is passed as `lang` (hint only); the model still replies in the user's language.
