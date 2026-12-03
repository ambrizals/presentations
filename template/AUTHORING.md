# Presentation authoring guide (for AI and humans)

> Indonesian version: [`AUTHORING.id.md`](AUTHORING.id.md). This English file is the one embedded in the AI system prompt.

Every presentation is **one folder** inside the library folder chosen in the app:

```
presentation-name/
  index.html   # required
  meta.json    # optional (title, description, ...)
  cover.png    # optional thumbnail
  assets/      # local images, fonts, css, js
```

## Hard rules
1. Start from `template/index.html`. Keep the `ENGINE` block (1920×1080 canvas, keyboard navigation, progress bar).
2. One slide = one `<section class="slide">` placed directly inside `<div id="stage">`. Never put slides outside `#stage`.
3. The design size is fixed at **1920×1080 px**. Use px for every size; never `vw`/`vh`.
4. **It must work offline**: no CDN, no Google Fonts. Keep assets in the same folder and refer to them with relative paths (`assets/photo.png`).
5. Change colors and fonts through the CSS variables in `:root` (`--bg`, `--fg`, `--muted`, `--accent`, `--font`).
6. Put the presentation title in `<title>`. Do not capture the `Escape` key (the app uses it to exit).
7. Do not use `localStorage`, network `fetch`, `window.open`, or external links: presentations run in a sandboxed iframe. To persist data use `Deck.state` (see below).

## Keep it editable visually in the Studio
Users change a presentation by clicking elements (no code). That only works for elements that **exist in the HTML source**, so:
- Write text directly in leaf elements (`h1`, `h2`, `p`, `li`, `button`); do not build it with JavaScript. Elements created by a script (for example a quiz result) still work, but cannot be edited visually.
- One slide = `<section class="slide">` directly in `#stage`. Give an `id` to any slide that a `data-goto` points at.
- The visual Studio lets people move, resize and rotate elements by hand. That is stored as inline `position: relative; left/top`, `width/height`, `rotate` and `z-index` on the element. **Preserve these inline declarations when you edit a deck**, and do not use an inline `transform` on elements that have `data-anim` (the animation uses `transform`; use `rotate` instead).
- Style through CSS variables in `:root` (`--bg`, `--fg`, `--accent`, `--font`, ...) and classes; the Studio edits those variables through its theme picker. Use inline `style` only for small adjustments.
- Media uses a `src` relative to `assets/` (`<img src="assets/photo.png">`, `<video src="assets/clip.mp4" controls>`).
- Avoid needless nesting; one block of text = one element.
- Flowcharts: use `<div data-flow style="position: relative; width: 1640px; height: 620px">` containing one `<svg data-flow-edges ...></svg>` and node `<div data-node="n1" data-shape="terminal|process|decision|end" style="position: absolute; left: Npx; top: Npx; width: Npx; height: Npx">Label</div>` elements. Draw arrows inside the svg as `<g data-from="n1" data-to="n2" data-stroke="#1f2937"><path d="..." fill="none" stroke="#1f2937" stroke-width="3"/><polygon points="..." fill="#1f2937"/></g>` (no `marker`/`url()`, no script). Keep node ids unique (`n1`, `n2`, ...); the Studio recomputes the arrows when nodes move.

## Interactivity (already in the template engine)
| Need | How |
|---|---|
| Jump to a slide / branching menu | Give the slide an `id` (`<section class="slide" id="quiz">`), then `<button class="btn" data-goto="quiz">`. A number also works: `data-goto="3"`. |
| Your own click handling | `button`, `a`, `input`, `select`, `label`, `video`, `audio`, or any element with `data-interactive` does **not** advance the slide when clicked. Attach `addEventListener('click', …)` as usual. |
| Entrance animation | `data-anim="fade\|fade-up\|zoom\|slide-left"`, delay with `style="--delay:.3s"`. The animation replays every time the slide is shown. |
| Local video/audio | `<video src="assets/clip.mp4" controls>`; add `data-autoplay` to play automatically when the slide appears. It is stopped automatically when the slide is left. |
| Your own code hooks | `Deck.on(function (d) { /* d.index, d.id, d.slide */ })` or the `slidechange` / `deckready` events on `document`. Other API: `Deck.next()`, `Deck.prev()`, `Deck.goto(idOrNumber)`, `Deck.current`. |

### Persisting data (quiz scores, user choices)
```js
Deck.state.get('quiz1');          // read (synchronous; initial value is undefined)
Deck.state.set('quiz1', '42');    // save (value must be JSON-serializable)
Deck.state.ready.then(render);    // saved data is only available once this promise resolves
```
- The app stores the data per presentation and keeps it between sessions. The **Reset data** button in the presentation view clears it.
- **Read state only inside `Deck.state.ready.then(...)`**, never when your script first runs. (Do not rely on the `deckready` event: it can be missed if your script is attached after the engine.)
- Total limit is about 1 MB per presentation. Do not store large data (images/base64).
- In a plain browser (without the app) state lives in memory only, so the file can still be tested in a browser.
- See a complete example in `examples/interaktif/index.html`.

## meta.json (every field is optional)
```json
{ "title": "…", "description": "…", "author": "…", "date": "YYYY-MM-DD", "thumbnail": "cover.png" }
```
Without `title` the app uses the `<title>` in the HTML, then the folder name.

## Navigation while presenting
`→ ↓ Space Enter PageDown` forward · `← ↑ Backspace PageUp` back · `Home/End` first/last · click the screen (left third = back) · `Esc` returns to the list.

## Example prompt for an AI
> Create a presentation about "<topic>" with <N> slides in <language>. Follow `AUTHORING.md` and start from `template/index.html`. Use `data-goto` and `Deck.state` where interaction is needed. Output the `index.html` and `meta.json` files (no external dependencies).
