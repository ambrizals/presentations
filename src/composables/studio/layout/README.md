# `src/composables/studio/layout/`: which Studio layout is showing

| File | What it does |
|---|---|
| `useStudioView.ts` | The Studio view of the open deck: `design` (the editor) or `ai` (chat + large preview). Remembered per deck in `localStorage["studio.view"]`; exposes `view`, `isAi`, `set`, `toggle`. |
| `useStudioView.test.ts` | Default, per-deck persistence, toggling, deck switch and corrupt storage. |
