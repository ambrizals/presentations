# `src/components/atoms/`: smallest building blocks

Single controls and indicators that other components embed. See [`../README.md`](../README.md) for the levels and the import rules (atoms import no other component level).

| File | What it does |
|---|---|
| `MenuSelect.vue` | Menu/select built on a teleported, viewport-clamped popover (`field` variant for forms). Used by the chat panel, the inspector, the font picker and the settings panels. |
| `ColorField.vue` | Colour input with theme swatches and a hex field. |
| `NumberField.vue` | Stepper input with min/max/decimals. |
| `ActivityBar.vue` | VS Code-style icon bar choosing the Studio's side panel (AI assistant, slides); clicking the active icon collapses it. |
| `SlideThumb.vue` | One lazily loaded `?mode=thumb` iframe scaled to its container; loads through `src/lib/thumbQueue.ts`. |
