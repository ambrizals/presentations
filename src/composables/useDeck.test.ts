import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

// Backend palsu: disk + draft di memori, dan log perintah yang dipanggil.
let disk = { html: "<p>asli</p>", meta: '{"title":"T"}' };
let draft: string | null = null;
let failDraft = false;
let calls: { cmd: string; args: Record<string, unknown> }[] = [];
const count = (cmd: string) => calls.filter((c) => c.cmd === cmd).length;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "deck_read": return { ...disk };
      case "deck_write": disk.html = args.html as string; draft = null; return null; // seperti Rust: menulis membuang draft
      case "deck_update_meta": disk.meta = args.meta as string; return null;
      case "deck_draft_set":
        if (failDraft) throw { code: "deck.too_large", params: {} };
        draft = args.html as string;
        return null;
      case "deck_draft_clear": draft = null; return null;
    }
    throw new Error("unexpected " + cmd);
  },
}));
let confirmAnswer = true;
vi.mock("../lib/dialog", () => ({ confirmAction: async () => confirmAnswer }));
vi.mock("vue", async (orig) => ({ ...(await orig<typeof import("vue")>()), onBeforeUnmount: () => {} }));

import { useDeck } from "./useDeck";

async function setup(autosave: boolean) {
  const on = ref(autosave);
  const deck = useDeck(() => "d1", on);
  await deck.load();
  calls = [];
  return { deck, on };
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  disk = { html: "<p>asli</p>", meta: '{"title":"T"}' };
  draft = null;
  calls = [];
  confirmAnswer = true;
  failDraft = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("auto save on (default behaviour)", () => {
  it("writes to disk after the debounce and never uses the draft", async () => {
    const { deck } = await setup(true);
    deck.applyEdit("<p>baru</p>", false);
    expect(deck.status.value).toBe("dirty");
    await tick(699);
    expect(count("deck_write")).toBe(0);
    await tick(2);
    expect(disk.html).toBe("<p>baru</p>");
    expect(deck.status.value).toBe("saved");
    expect(count("deck_draft_set")).toBe(0);
  });

  it("writes structural edits immediately", async () => {
    const { deck } = await setup(true);
    deck.applyEdit("<p>struktur</p>", true);
    await tick(0);
    expect(disk.html).toBe("<p>struktur</p>");
  });

  it("saves the meta file on its own debounce", async () => {
    const { deck } = await setup(true);
    deck.editMeta('{"title":"Baru"}');
    await tick(701);
    expect(disk.meta).toBe('{"title":"Baru"}');
  });
});

describe("auto save off", () => {
  it("keeps edits in the in-memory draft and leaves the file untouched", async () => {
    const { deck } = await setup(false);
    const before = deck.previewKey.value;
    deck.applyEdit("<p>draft</p>", false);
    expect(deck.status.value).toBe("unsaved");
    await tick(301);
    expect(draft).toBe("<p>draft</p>");
    expect(count("deck_write")).toBe(0);
    expect(disk.html).toBe("<p>asli</p>");
    expect(deck.status.value).toBe("unsaved");
    expect(deck.hasUnsaved()).toBe(true);
    expect(deck.dirty.value).toBe(true);
    expect(deck.previewKey.value).toBe(before); // edit gaya sudah tampil di iframe: tidak perlu reload
    await tick(5000);
    expect(count("deck_write")).toBe(0); // tidak ada penyimpanan diam-diam
  });

  it("pushes structural edits to the draft at once and reloads the preview from it", async () => {
    const { deck } = await setup(false);
    const before = deck.previewKey.value;
    deck.applyEdit("<p>slide baru</p>", true);
    await tick(0);
    expect(draft).toBe("<p>slide baru</p>");
    expect(deck.previewKey.value).toBe(before + 1);
    expect(count("deck_write")).toBe(0);
  });

  it("code editor edits also go to the draft only", async () => {
    const { deck } = await setup(false);
    deck.editHtml("<p>kode</p>");
    await tick(301);
    expect(draft).toBe("<p>kode</p>");
    expect(count("deck_write")).toBe(0);
  });

  it("does not write meta until saved", async () => {
    const { deck } = await setup(false);
    deck.editMeta('{"title":"Baru"}');
    await tick(5000);
    expect(count("deck_update_meta")).toBe(0);
    expect(deck.status.value).toBe("unsaved");
    await deck.save();
    expect(disk.meta).toBe('{"title":"Baru"}');
    expect(deck.status.value).toBe("saved");
  });

  it("save() writes the latest buffer (html and meta), clears the draft and settles", async () => {
    const { deck } = await setup(false);
    deck.applyEdit("<p>satu</p>", false);
    deck.applyEdit("<p>dua</p>", false);
    deck.editMeta('{"title":"M"}');
    await deck.save();
    expect(count("deck_write")).toBe(1);
    expect(disk).toEqual({ html: "<p>dua</p>", meta: '{"title":"M"}' });
    expect(draft).toBeNull();
    expect(deck.status.value).toBe("saved");
    expect(deck.hasUnsaved()).toBe(false);
    await tick(5000);
    expect(count("deck_write")).toBe(1);
  });

  it("undoing back to the saved content drops the draft and is no longer unsaved", async () => {
    const { deck } = await setup(false);
    deck.applyEdit("<p>x</p>", true);
    await tick(0);
    expect(draft).toBe("<p>x</p>");
    deck.undo();
    await tick(0);
    expect(draft).toBeNull();
    expect(count("deck_draft_clear")).toBe(1);
    expect(deck.status.value).toBe("saved");
  });

  it("a failing draft push surfaces an error instead of pretending it worked", async () => {
    const { deck } = await setup(false);
    failDraft = true;
    deck.applyEdit("<p>y</p>", true);
    await tick(0);
    expect(deck.status.value).toBe("error");
    expect(deck.saveError.value).toBeTruthy();
    expect(deck.hasUnsaved()).toBe(true);
  });
});

describe("switching the mode while editing", () => {
  it("turning auto save on saves what is pending", async () => {
    const { deck, on } = await setup(false);
    deck.applyEdit("<p>tertunda</p>", false);
    await tick(301);
    on.value = true;
    await nextTick();
    await tick(0);
    expect(disk.html).toBe("<p>tertunda</p>");
    expect(deck.status.value).toBe("saved");
  });

  it("turning auto save off converts a scheduled disk write into a draft", async () => {
    const { deck, on } = await setup(true);
    deck.applyEdit("<p>jadwal</p>", false);
    on.value = false;
    await nextTick();
    await tick(0);
    expect(draft).toBe("<p>jadwal</p>");
    await tick(5000);
    expect(count("deck_write")).toBe(0);
    expect(deck.status.value).toBe("unsaved");
  });
});

describe("ensureSaved (before the AI, history restore, presenting)", () => {
  it("is a no-op when auto save is on or nothing is pending", async () => {
    const a = await setup(true);
    expect(await a.deck.ensureSaved()).toBe(true);
    const b = await setup(false);
    expect(await b.deck.ensureSaved()).toBe(true);
    expect(count("deck_write")).toBe(0);
  });

  it("asks first when manual changes are pending, and saves on OK", async () => {
    const { deck } = await setup(false);
    deck.applyEdit("<p>perlu</p>", false);
    await tick(301);
    expect(await deck.ensureSaved()).toBe(true);
    expect(disk.html).toBe("<p>perlu</p>");
  });

  it("cancelling keeps the file untouched and tells the caller to stop", async () => {
    const { deck } = await setup(false);
    deck.applyEdit("<p>perlu</p>", false);
    await tick(301);
    confirmAnswer = false;
    expect(await deck.ensureSaved()).toBe(false);
    expect(disk.html).toBe("<p>asli</p>");
    expect(deck.hasUnsaved()).toBe(true);
  });
});

describe("loading", () => {
  it("starts from disk and discards a stale draft left by a previous session", async () => {
    draft = "<p>sisa</p>";
    const { deck } = await setup(false);
    expect(draft).toBeNull();
    expect(deck.html.value).toBe("<p>asli</p>");
    expect(deck.status.value).toBe("saved");
  });
});
