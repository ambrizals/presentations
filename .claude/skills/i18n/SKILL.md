---
name: i18n
description: How to add or change user-visible text and languages in Presentation Studio (vue-i18n, locales/en and locales/id JSON areas, plurals, i18n-t, Rust error codes, template placeholders). Use whenever you touch UI text, add an error, add a language, or a test says a key is missing, unused or untranslated.
---

# i18n

English is the source language; Indonesian is the second. Full guide: `docs/i18n.md`.

## Add or change a UI string

1. Pick the area file in `src/i18n/locales/en/` (`common, home, viewer, studio, chat, inspector, settings, fonts, templates, errors`) and add a nested key. Add the **same key** to `src/i18n/locales/id/`.
2. Use it: in components `const { t } = useI18n()` then `{{ t("area.key") }}` / `:title="t('area.key')"`; in TypeScript `import { t } from "@/i18n"`.
3. Parameters: `"{n} messages"` with `t("area.key", { n })`. Plurals: `"{n} message | {n} messages"` and `t("area.key", { n }, n)`.
4. Markup in a sentence: `<i18n-t keypath="area.key" tag="p"><template #name><code>x</code></template></i18n-t>`.
5. Run `pnpm test`.

## Rules

- Never hard-code visible text (templates are scanned for static text; code for Indonesian literals).
- Never concatenate fragments; one sentence per key with parameters.
- No raw `@`, `|`, or stray `{`/`}` inside messages; keep `{placeholders}` identical across languages.
- Dynamic keys need a literal prefix: `` t(`fonts.${id}`) ``.
- Do not name a local variable `t` where the translation function is used (shadowing bug; use `th`, `meta`, …).
- Keep existing Indonesian wording unchanged when moving text.

## Errors

- Frontend/editor errors: `DeckSourceError(code, "errors.source.xxx", params)`; texts under `errors.source|style|attr|editor.*`.
- Rust errors: `AppError::new("scope.code").with("key", value)`; add `errors.scope.code` in both languages (`tests/errors-parity.test.ts` scans `src-tauri/src/` recursively). Raw system/provider text goes in the `detail` param and is shown through the `{suffix}` placeholder.
- Show errors with `errorText(e)` from `src/lib/errors.ts`, never `String(e)`.

## Adding a language

Copy `locales/en/` to `locales/<code>/`, translate, register in `src/i18n/locales/index.ts` and `LANGUAGES` in `src-tauri/src/settings/domain.rs`, add the language to `template/strings.json` (and optionally `language_name` in `src-tauri/src/ai/domain/prompt.rs`), then run the tests: they list every missing key/placeholder/error code.

## Not translated on purpose

Deck content and AI replies (they follow the user's language), text already saved in chat threads, and the Indonesian example decks. Default thread titles are tokens (`@untitled`, `@legacy`) displayed through `threadTitle()`.
