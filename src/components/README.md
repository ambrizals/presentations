# `src/components/`: Vue components, organised by Atomic Design

Components are sorted by **size and role** into three levels. Reuse across pages is a hint, not the rule: most of this app lives on one page (the Studio), so "used by several pages" alone would turn almost everything into an organism.

| Level | What belongs here | How to recognise it |
|---|---|---|
| [`atoms/`](atoms/README.md) | The smallest building blocks: a single control or element, used inside many other components. | One job, no knowledge of any page, little or no state of its own, no other component of this app inside it (apart from other atoms). |
| [`molecules/`](molecules/README.md) | Mid-size, self-contained pieces made of atoms: a menu, a popover, a card, a small form. Usable on more than one page. | Composes atoms into one recognisable widget; takes props and emits events; could be dropped onto another page unchanged. |
| [`organisms/`](organisms/README.md) | Large parts of a page: panels and dialogs. Usually used by one kind of page. | Arranges molecules and atoms into a section of a page (the chat panel, the inspector, the preview). May talk to composables passed in by the view. |

Pages themselves live in [`../views/`](../views/README.md) and only arrange organisms; `App.vue` is the shell.

## Where does a new component go?

1. A single input/button/indicator that other components will embed → `atoms/`.
2. A reusable widget made of atoms (a menu, a card, a picker) → `molecules/`.
3. A big section of a screen, or a dialog, that one page assembles → `organisms/`.
4. Unsure between two levels? Pick the lower one if two or more other components embed it, the higher one if only its page does.

## Import direction (enforced by `tests/architecture.test.ts`)

```
views  →  organisms  →  molecules  →  atoms
```

- An atom never imports a molecule or an organism.
- A molecule imports atoms only.
- An organism may import molecules and atoms.
- A component never imports a view.

Import across folders with the alias (`@/components/atoms/MenuSelect.vue`); inside one folder use `./Name.vue`.

## Rules for every component

- All text goes through `useI18n()` (templates are scanned by `tests/no-hardcoded-text.test.ts`).
- Popovers teleport to `body` and position with `src/lib/floating.ts`.
- Components take props and emit events; deck editing logic lives in `src/composables/studio/editor/useDeckEditor.ts` and `src/lib/deckSource.ts`.
- Every new `.vue` file is listed in the README of its folder (`tests/docs.test.ts`).
