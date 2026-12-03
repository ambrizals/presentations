# `examples/`: sample presentations

Open this folder as the library in the app to try them. Each folder is a presentation (`index.html`, optional `meta.json` and `assets/`). The content is Indonesian.

| Folder | What it shows |
|---|---|
| `belajar-variabel/` | A kid-friendly interactive lesson on programming variables (boxes, robot form, math simulation, quiz, notes) with custom SVG assets and persisted state. The quiz and robot form use `Deck.state`. |
| `contoh-presentasi/` | The minimal three-slide starter. |
| `interaktif/` | Branching navigation with `data-goto`, a persisted quiz, and animations. The reference for `Deck.state.ready.then(...)`. |
| `kedua/` | A second minimal deck **without** `meta.json` (title falls back to `<title>`, then the folder name). |

## Notes

- Using the Studio on a deck writes `.studio/` (history, conversations) inside its folder. Those hidden folders are not part of the sample and may be deleted.
- Decks here are independent copies of `template/index.html`; they are not updated automatically when the template changes.
