# `ai/infrastructure/`

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `provider_client.rs` | HTTP to Anthropic and OpenAI-compatible APIs: stream, complete, test connection, list models. |
| `keychain.rs` | API keys in the OS Keychain. |
| `settings_store.rs` | Provider/base URL/model in the settings store. |
| `jobs.rs` | `AiJobs`: running requests that Stop can abort. |
