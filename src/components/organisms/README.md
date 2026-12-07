# `src/components/organisms/`: large parts of a page

Panels and dialogs that one kind of page assembles from molecules and atoms. See [`../README.md`](../README.md) for the levels and the import rules (organisms may import molecules and atoms).

Studio layout (Design view; the AI view shows only `ChatPanel` and a view-only `PreviewPane`, switched with the `ViewSwitch` molecule): `ActivityBar` (atom) | side panel (`ChatPanel` or `SlideRail`) | `PreviewPane` (with the floating `InsertBar` molecule over its stage) | tabs: `InspectorPanel` / `CodeEditor`. Settings (`SettingsModal`, `AiConfigPanel`, `AiModesPanel`, `GeneralPanel`) live in the global modal, not in the Studio.

| File | Page | What it does |
|---|---|---|
| `ChatPanel.vue` | Studio | AI assistant UI: thread menu, context meter, messages (Markdown, typing effect, timestamps), summary divider, composer with provider/model pickers and the mode picker (Ask, Edit and custom modes, from the `modes` prop); a reply held by a review-first mode shows what it would change with Apply / Reject buttons; per-prompt fork/cancel/resend actions. Pure presentation: all state is passed in as props. |
| `SlideRail.vue` | Studio | Slide list with live thumbnails: select, drag to reorder (pointer-based), duplicate, delete, add from layouts. |
| `PreviewPane.vue` | Studio | The deck iframe (`sandbox="allow-scripts"`), the Edit/View switch (hidden with `showModeToggle=false` in the AI view), reload with the current slide kept, and `goto/post/setHash` exposed to the parent. Forwards `edit:*` messages only in Edit mode. |
| `InspectorPanel.vue` | Studio | The Design tab: Element and Theme sections for the selected element (including "Position & size": X/Y/W/H, rotation, layer, resets, the text-scaling option), built from atoms and molecules. Emits intent events; never edits the source itself. |
| `CodeEditor.vue` | Studio | CodeMirror 6 wrapper (HTML/JSON), lazy-loaded; external value changes do not re-emit. |
| `HistoryDialog.vue` | Studio | Version history (snapshots) with restore. |
| `SettingsModal.vue` | App (global) | The settings dialog opened from the title bar: a left rail of tabs (**General**, **AI configuration**) and the active panel. State comes from `useSettingsModal`; Esc/backdrop closes it. To add a tab, add an id to `SettingsTab`, an entry in the tab list and a panel component. |
| `AiModesPanel.vue` | App (global) | Settings tab "AI modes": lists the built-in modes (read only) and manages custom modes: name, description, permissions (change slides, write assets, change deck info, review first) and extra instructions. Saves through `useAiModes`. |
| `AiConfigPanel.vue` | App (global) | Provider, Base URL, model, API key (write-only), test connection, reload models, delete key. Rendered inside `SettingsModal.vue`. |
