# `src/composables/`: state and logic, organised by page and domain

A composable lives **where it is used**. The folder tells you which part of the app owns it, so you never have to search all the files to find who depends on one.

```
composables/
  studio/            only the Studio page uses these
    deck/            the open deck: file buffer, autosave, undo/redo
    editor/          the visual editor on top of the deck
    ai/              the AI assistant: chat, threads
    layout/          which Studio view shows (Design or AI)
  shared/            used by more than one page (or by the app shell)
```

## Where does a new composable go?

1. Only one page uses it → that page's folder (`studio/`, and later `home/`, `viewer/` …), grouped in a **domain** subfolder (`deck/`, `editor/`, `ai/`). Create a new domain folder when it does not belong to an existing one.
2. Two or more pages (or `App.vue` and a page) use it → [`shared/`](shared/README.md).
3. A composable that is only a helper for one other composable stays next to it (same folder) instead of going to `shared/`.
4. Pure helpers with no Vue state (parsing, validation, text patching) are not composables: they go to `src/lib/`.

A page folder has a `README.md`; each domain folder has one too, listing every file (`tests/docs.test.ts`).

## Dependency rules (enforced by `tests/architecture.test.ts`)

- A page folder never imports another page folder (`studio/` ↛ `home/`). If two pages need the same thing, move it to `shared/`.
- `shared/` never imports a page folder.
- Domains inside one page talk through **arguments**, not imports: `useAiChat` receives a small `DeckHandle` (`ensureSaved`, `adoptHtml`) and `useDeckEditor` receives its own; `StudioView` wires them to `useDeck`. That keeps `deck/`, `editor/` and `ai/` independent and unit-testable.
- Import across folders with the alias (`@/composables/shared/useRecent`); inside one folder use `./x`.

## Kinds of composable

- **Singleton**: module-level state shared by all callers (`useRecent`, `useAiConfig`, `useSettingsModal`). Lives in `shared/`.
- **Per deck**: created once per open deck by `StudioView` (`useDeck`, `useDeckEditor`, `useThreads`, `useAiChat`, `useAutosave`). Lives in `studio/`.
- **Per iframe**: bound to one preview iframe (`usePresentationBridge`). Used by the Studio preview and the Viewer, so it is in `shared/`.

## Gotchas

- `useDeckEditor` and `useAiChat` take their dependencies as arguments (`deck`, `threads`, callbacks), which is what makes them unit-testable.
- `useAiChat` uses `requestAnimationFrame` for the typing effect; tests that import it must stub it.
- Local variables must not be called `t` in files that import the translation function.
- Tests sit next to the code they test (`useX.test.ts`).
