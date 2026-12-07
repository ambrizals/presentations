import { beforeEach, describe, expect, it, vi } from "vitest";

// Penyimpanan palsu: meniru perintah Rust (thread_*, chat_*).
const disk = new Map<string, string>();
let legacy: string | null = null;
let retired = false;
const calls: string[] = [];

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    calls.push(cmd);
    switch (cmd) {
      case "thread_index_load": return disk.get("index") ?? null;
      case "thread_index_save": disk.set("index", args.json); return null;
      case "thread_load": return disk.get(args.tid) ?? null;
      case "thread_save": disk.set(args.tid, args.json); return null;
      case "thread_delete": disk.delete(args.tid); return null;
      case "chat_load": return legacy;
      case "chat_retire_legacy": retired = true; legacy = null; return null;
    }
    throw new Error("unexpected " + cmd);
  },
}));
vi.mock("vue", async (orig) => ({ ...(await orig<typeof import("vue")>()), onBeforeUnmount: () => {} }));

import { MAX_ITEMS, deriveTitle, useThreads } from "./useThreads";

const msg = (role: "user" | "assistant", text: string) => ({ id: Math.random().toString(36), role, text });
const fresh = () => useThreads(() => "deck");

beforeEach(() => {
  disk.clear();
  legacy = null;
  retired = false;
  calls.length = 0;
});

describe("first load", () => {
  it("creates an empty thread when there is nothing yet", async () => {
    const t = fresh();
    await t.load();
    expect(t.loaded.value).toBe(true);
    expect(t.items.value).toEqual([]);
    expect(t.metas.value).toHaveLength(1);
    expect(JSON.parse(disk.get("index")!).active).toBe(t.activeId.value);
    expect(retired).toBe(false);
  });

  it("migrates the legacy chat.json into the first thread, then retires it", async () => {
    legacy = JSON.stringify([msg("user", "buat slide"), msg("assistant", "siap")]);
    const t = fresh();
    await t.load();
    expect(t.items.value).toHaveLength(2);
    expect(t.metas.value[0].title).toBe("@legacy"); // token: tampil sesuai bahasa aktif
    expect(t.metas.value[0].titleAuto).toBe(false);
    expect(retired).toBe(true);
    // muat ulang: tidak lagi bermigrasi
    const again = fresh();
    await again.load();
    expect(again.items.value).toHaveLength(2);
    expect(again.metas.value).toHaveLength(1);
  });

  it("survives a corrupt thread file or index by starting fresh", async () => {
    disk.set("index", "{ rusak");
    const t = fresh();
    await t.load();
    expect(t.loaded.value).toBe(true);
    expect(t.items.value).toEqual([]);
  });
});

describe("saving", () => {
  it("derives the title from the first user message and persists after the debounce", async () => {
    vi.useFakeTimers();
    const t = fresh();
    await t.load();
    t.items.value.push(msg("user", "Tolong buatkan presentasi tentang tata surya untuk anak sekolah dasar"));
    t.touch();
    expect(t.metas.value[0].title).toBe("Tolong buatkan presentasi tentang tata surya untuk anak sekolah dasar".slice(0, 40).trimEnd() + "…");
    expect(t.metas.value[0].count).toBe(1);
    const id = t.activeId.value;
    expect(disk.get(id)).not.toContain("tata surya"); // belum disimpan (debounce)
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.get(id)).toContain("tata surya");
    vi.useRealTimers();
  });

  it("keeps a custom title once renamed", async () => {
    const t = fresh();
    await t.load();
    await t.rename(t.activeId.value, "  Tema   ceria ");
    t.items.value.push(msg("user", "pesan pertama"));
    t.touch();
    expect(t.metas.value[0].title).toBe("Tema ceria");
    await t.flush();
    expect(JSON.parse(disk.get("index")!).threads[0].title).toBe("Tema ceria");
  });

  it("trims to MAX_ITEMS and shifts summary indices so they still point at the same messages", async () => {
    const t = fresh();
    await t.load();
    for (let i = 0; i < MAX_ITEMS + 10; i++) t.items.value.push(msg(i % 2 ? "assistant" : "user", `p${i}`));
    t.thread.value!.summary = { text: "s", upto: 50, at: 0, auto: false };
    t.touch();
    expect(t.items.value).toHaveLength(MAX_ITEMS);
    expect(t.items.value[0].text).toBe("p10");
    expect(t.thread.value!.summary!.upto).toBe(40);
  });
});

describe("managing threads", () => {
  it("reuses an empty active thread instead of piling up blanks", async () => {
    const t = fresh();
    await t.load();
    await t.create();
    await t.create();
    expect(t.metas.value).toHaveLength(1);
  });

  it("creates, switches and keeps each thread's own messages and summary", async () => {
    const t = fresh();
    await t.load();
    const first = t.activeId.value;
    t.items.value.push(msg("user", "satu"));
    t.thread.value!.summary = { text: "ringkas", upto: 1, at: 1, auto: true };
    t.touch();
    await t.create();
    const second = t.activeId.value;
    expect(second).not.toBe(first);
    expect(t.items.value).toEqual([]);
    t.items.value.push(msg("user", "dua"));
    t.touch();
    await t.switchTo(first);
    expect(t.items.value.map((i) => i.text)).toEqual(["satu"]);
    expect(t.thread.value!.summary?.text).toBe("ringkas");
    await t.switchTo(second);
    expect(t.items.value.map((i) => i.text)).toEqual(["dua"]);
    expect(t.thread.value!.summary).toBeNull();
  });

  it("renaming an inactive thread changes only the index, and the title sticks when it is opened", async () => {
    const t = fresh();
    await t.load();
    const first = t.activeId.value;
    t.items.value.push(msg("user", "satu"));
    t.touch();
    await t.create();
    await t.rename(first, "Judul baru");
    await t.switchTo(first);
    expect(t.thread.value!.title).toBe("Judul baru");
    expect(t.thread.value!.titleAuto).toBe(false);
  });

  it("deleting the active thread opens the most recent other one; deleting the last starts fresh", async () => {
    const t = fresh();
    await t.load();
    const a = t.activeId.value;
    t.items.value.push(msg("user", "a"));
    t.touch();
    await t.create();
    const b = t.activeId.value;
    t.items.value.push(msg("user", "b"));
    t.touch();
    await t.remove(b);
    expect(t.activeId.value).toBe(a);
    expect(disk.has(b)).toBe(false);
    expect(t.metas.value.map((m) => m.id)).toEqual([a]);
    await t.remove(a);
    expect(t.metas.value).toHaveLength(1);
    expect(t.activeId.value).not.toBe(a);
    expect(t.items.value).toEqual([]);
  });

  it("drops an index entry whose file went missing instead of failing", async () => {
    const t = fresh();
    await t.load();
    const a = t.activeId.value;
    t.items.value.push(msg("user", "a"));
    t.touch();
    await t.create();
    await t.flush();
    disk.delete(a);
    await t.switchTo(a);
    expect(t.metas.value.some((m) => m.id === a)).toBe(false);
  });
});

describe("deriveTitle", () => {
  it("collapses whitespace and truncates long text", () => {
    expect(deriveTitle("  halo \n  dunia ")).toBe("halo dunia");
    expect(deriveTitle("x".repeat(100)).length).toBe(41);
    expect(deriveTitle("   ")).toBe("@untitled");
  });
});
