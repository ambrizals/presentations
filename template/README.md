# `template/`: the deck template and authoring guide

| File | Purpose |
|---|---|
| `index.html` | The starter deck and **engine** (1920×1080 stage scaled to fit, keyboard/click navigation, `data-goto`, `data-anim`, media autoplay, `Deck` API, persistent state through `window.deckState`). New presentations are created from it. English placeholder text. |
| `meta.json` | Starter metadata (title, description, author, date, thumbnail). |
| `strings.json` | Translations of the template's placeholder phrases per language, used by `deck::create` (`{ "<lang>": { "<English text>": "<translation>" } }`). Every key must still exist in `index.html`/`meta.json` (a Rust test checks). |
| `AUTHORING.md` | The deck authoring rules. **Embedded in the AI system prompt**, so it is written in English and must stay accurate. |
| `AUTHORING.id.md` | Indonesian copy for humans (not embedded). Update it when `AUTHORING.md` changes. |

## Editing rules

- Keep the `ENGINE` block intact; the Studio and the AI rely on `#stage`, `.slide`, `data-goto`, `data-anim`, `Deck` and `Deck.state.ready`.
- If you change placeholder text in `index.html`, update `strings.json` too.
- Changes here need a Rust rebuild because the files are embedded (`include_str!`).
- The example decks in [`../examples/`](../examples/README.md) are copies, not links: they do not change when the template does.
