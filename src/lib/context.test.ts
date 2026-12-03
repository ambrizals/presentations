import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatTypes";
import {
  AUTO_COMPACT_RATIO, CONTEXT_BUDGET, KEEP_RECENT, contextTokens, entriesAfter, estimateTokens, needsCompaction, planCompaction, trimToBudget,
} from "./context";

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];
let n = 0;
const m = (role: "user" | "assistant", text: string, extra: Partial<ChatItem> = {}): ChatItem => ({ id: `m${n++}`, role, text, ...extra });
const convo = (count: number, size = 40) =>
  Array.from({ length: count }, (_, i) => m(i % 2 === 0 ? "user" : "assistant", `${i}:`.padEnd(size, "x")));

describe("entriesAfter", () => {
  it("skips errors, notices, empty text, and everything before `upto`", () => {
    const items = [m("user", "lama"), m("user", "a"), m("assistant", "", { error: "gagal" }), m("assistant", "catatan", { notice: "x" }), m("assistant", "   "), m("assistant", "b")];
    expect(entriesAfter(items, 0).map((e) => e.content)).toEqual(["lama", "a", "b"]);
    expect(entriesAfter(items, 1).map((e) => e.content)).toEqual(["a", "b"]);
    expect(entriesAfter(items, 99)).toEqual([]);
    expect(entriesAfter(items, 1).map((e) => e.index)).toEqual([1, 5]);
  });
});

describe("estimates and budget", () => {
  it("estimates ~4 chars per token and sums summary + active messages", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    const items = convo(4, 40);
    const base = contextTokens(items, null);
    const withSummary = contextTokens(items, { text: "x".repeat(400), upto: 2, at: 0, auto: false });
    expect(withSummary).toBeLessThan(base + 100); // dua pesan pertama keluar, ringkasan masuk
    expect(withSummary).toBeGreaterThan(100); // ringkasan dihitung
  });

  it("flags compaction past 90% of the budget", () => {
    expect(needsCompaction(CONTEXT_BUDGET * AUTO_COMPACT_RATIO)).toBe(false);
    expect(needsCompaction(CONTEXT_BUDGET * AUTO_COMPACT_RATIO + 1)).toBe(true);
  });

  it("trims the oldest messages from what is sent, never below the minimum", () => {
    const entries = entriesAfter(convo(10, 400), 0);
    const trimmed = trimToBudget(entries, 0, 500);
    expect(trimmed.length).toBeLessThan(entries.length);
    expect(trimmed.length).toBeGreaterThanOrEqual(2);
    expect(last(trimmed)!).toEqual(last(entries)!); // yang terbaru dipertahankan
    expect(trimToBudget(entries, 0, 1_000_000)).toHaveLength(entries.length);
    expect(trimToBudget(entries, 0, 1)).toHaveLength(2);
  });
});

describe("planCompaction", () => {
  it("keeps the latest messages verbatim and summarizes the rest", () => {
    const items = convo(10);
    const plan = planCompaction(items, null)!;
    expect(plan.toSummarize).toHaveLength(10 - KEEP_RECENT);
    expect(plan.newUpto).toBe(10 - KEEP_RECENT);
    expect(last(plan.toSummarize)!.index).toBe(plan.newUpto - 1);
  });

  it("returns null when there is nothing worth summarizing", () => {
    expect(planCompaction(convo(KEEP_RECENT), null)).toBeNull();
    expect(planCompaction([], null)).toBeNull();
  });

  it("is cumulative: only messages after the previous summary are folded in", () => {
    const items = convo(14);
    const first = planCompaction(items, null)!;
    const summary = { text: "s", upto: first.newUpto, at: 0, auto: false };
    // setelah pemadatan pertama hanya KEEP_RECENT pesan yang tersisa: belum ada lagi yang perlu diringkas
    expect(planCompaction(items, summary)).toBeNull();
    // percakapan berlanjut: yang diringkas hanya pesan setelah ringkasan lama
    const more = [...items, ...convo(6)];
    const second = planCompaction(more, summary)!;
    expect(second.toSummarize[0].index).toBe(first.newUpto);
    expect(second.newUpto).toBe(more.length - KEEP_RECENT);
    expect(planCompaction(more, { ...summary, upto: second.newUpto })).toBeNull();
  });

  it("uses item indices even when errors/notices sit between messages", () => {
    const items = [m("user", "1"), m("assistant", "", { error: "x" }), m("assistant", "2"), m("user", "3"), m("assistant", "4"), m("user", "5"), m("assistant", "6")];
    const plan = planCompaction(items, null)!;
    expect(plan.toSummarize.map((e) => e.content)).toEqual(["1", "2"]);
    expect(plan.newUpto).toBe(3); // indeks "3" pada items, bukan urutan di entries
  });
});
