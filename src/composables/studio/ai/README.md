# `src/composables/studio/ai/`: the AI assistant

`useAiChat` and `useThreads` stay together: the chat works on the active thread's items and takes `useThreads` as an argument. The AI provider settings (`useAiConfig`) are in [`../../shared/`](../../shared/README.md) because the global settings modal uses them too.

| File | What it does |
|---|---|
| `useAiChat.ts` | Sending messages (mode id: Ask, Edit or custom; replies held by a review-first mode are applied or rejected with `applyPending` / `discardPending`), streaming with the typing effect, undo of AI changes, a `report` on each reply that changed the deck (`lib/slideDiff.ts` + `lib/aiReport.ts`: slides added/updated/removed and next-step suggestions, shown in the AI view) and a `stage` (waiting / writing) for the progress line, context accounting and compaction (manual and automatic). `cancel()` aborts the request and moves the prompt back to the composer (`draft`, no error bubble; the file is never touched because Rust aborts before applying). `resend()` re-sends the last prompt unchanged and replaces its old reply (`resendIndex`; refused once that turn is summarised). Edits an old reply already applied are kept; use "Undo reply" first if they are unwanted. |
| `useAiChat.test.ts` | Unit tests for cancel, resend, error handling, modes, review-first and the reply report. |
| `useThreads.ts` | Chat sessions stored in `.studio/threads/`: create/switch/rename/delete, debounced save, trimming, migration of the legacy `chat.json`. |
| `useThreads.test.ts` | Unit tests for the thread store. |
