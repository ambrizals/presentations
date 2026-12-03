# `src/i18n/`: translations and language handling

| Path | What it does |
|---|---|
| `index.ts` | Creates the `vue-i18n` instance, merges `locales/<lang>/*.json` into namespaces (file name = namespace) and exports the global `t` and `currentLocale()`. |
| `useLocale.ts` | `initLocale()` (saved language, else system language) and `useLocale()` (`locale`, `languages`, `setLocale`). Persists through the `app_get_language` / `app_set_language` commands and sets `<html lang>`. |
| `locales/index.ts` | The supported languages (`LANGUAGES`), `DEFAULT_LOCALE` (`en`), `isLocale`, `detectLocale`. |
| `locales/en/*.json`, `locales/id/*.json` | Messages per area: `common`, `home`, `viewer`, `studio`, `chat`, `inspector`, `settings`, `fonts`, `templates`, `errors`. English is the source language. |

Full guide (writing messages, plurals, errors, adding a language): [`../../docs/i18n.md`](../../docs/i18n.md).

Quick rules: add every key to **both** languages; keep `{placeholders}` identical; no raw `@`, `|` or stray braces; no concatenated fragments. `pnpm test` enforces all of it.
