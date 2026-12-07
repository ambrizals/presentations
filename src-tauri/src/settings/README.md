# `settings/`: UI language

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the layers. |
| `domain.rs` | Supported languages. |
| `infrastructure.rs` | The saved language in the settings store. |
| `interface.rs` | Tauri commands: `app_get_language`, `app_set_language`. |
