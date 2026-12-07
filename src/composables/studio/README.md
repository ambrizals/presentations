# `src/composables/studio/`: composables used only by the Studio page

`StudioView.vue` creates these once per open deck and wires them together. They are grouped by domain; see [`../README.md`](../README.md) for the placement and dependency rules.

| Folder | Domain |
|---|---|
| [`deck/`](deck/README.md) | The open deck's files: load, save/draft, autosave switch, undo/redo. |
| [`editor/`](editor/README.md) | The visual editor: selection, style/attribute/structure edits, gestures from the preview iframe. |
| [`layout/`](layout/README.md) | Which Studio layout shows: Design (editor) or AI (chat + large preview). |
| [`ai/`](ai/README.md) | The AI assistant: sending prompts, streaming, cancel/resend, conversations (threads), context compaction. |

The domains do not import each other. `StudioView.vue` passes what one needs from another as function arguments.
