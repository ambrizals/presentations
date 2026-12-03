---
name: authoring-decks
description: The contract for presentation decks in this project (HTML folder, 1920x1080 stage, section.slide, data-goto, data-anim, Deck API, Deck.state, assets, meta.json) and how to write decks that stay editable in the visual Studio. Use when generating or editing a deck's index.html, changing the template or AUTHORING.md, or debugging why an element cannot be edited visually.
---

# Authoring decks

The authoritative guide is `template/AUTHORING.md` (embedded in the AI system prompt; Indonesian copy: `template/AUTHORING.id.md`). Start new decks from `template/index.html`, which contains the engine.

## Format at a glance

- A deck is a folder: `index.html` (required), `meta.json`, `assets/`. The Studio also creates a hidden `.studio/` folder; ignore it.
- One slide = `<section class="slide">` directly inside `<div id="stage">`. Stage is fixed **1920×1080 px**; use px, never `vw/vh`.
- Theme through CSS variables in `:root`: `--bg --fg --muted --accent --ok --bad --font`.
- Offline only: no CDN/web fonts/remote images. Media with `src` relative to `assets/`.
- Jumps: give a slide an `id`, then `<button class="btn" data-goto="id">` (a slide number also works).
- Entrance animation: `data-anim="fade|fade-up|zoom|slide-left"`, delay via `style="--delay:.3s"`.
- Persistent data: `Deck.state.get/set`, read only inside `Deck.state.ready.then(...)`; ~1 MB per deck.
- Do not capture `Escape`; do not use `localStorage`, network `fetch`, `window.open`, external links (the iframe is sandboxed).

## Keep it visually editable

The visual editor only works on elements that exist in the HTML source. Therefore:

- Write text directly in leaf elements (`h1/h2/p/li/button`), not via JavaScript. Script-generated elements (quiz results, simulations) work but are flagged "created by a script" and cannot be edited visually. This is expected.
- One block of text = one element. Avoid needless wrappers.
- Prefer classes and `:root` variables to inline `style`.

## Engine behaviours to remember

Clicks on `button, a, input, select, textarea, label, video, audio, [data-interactive]` do not advance the slide. Left third of the screen goes back. `Deck.on(fn)`, `Deck.goto`, `Deck.next/prev`, `Deck.current`. `deckready` can be missed; use `Deck.state.ready`.

## When you change the template or the guide

- `template/index.html` placeholders are English; mirror any change in `template/strings.json` (a Rust test checks every key still exists).
- Update both `AUTHORING.md` and `AUTHORING.id.md`.
- They are compiled in with `include_str!`: rebuild Rust to see changes in the AI prompt.
- Examples in `examples/` are independent copies; the Indonesian sample decks are not translated.

## Checking a deck

Open `index.html` directly in a browser (state falls back to memory), or in the Studio's "View" mode. Use the Studio's "Edit" mode to confirm the elements you expect are selectable.
