import type { ChatItem, ThreadSummary } from "./chatTypes";

/** Anggaran token untuk percakapan saja (ringkasan + pesan). index.html terbaru dan system prompt dihitung terpisah. */
export const CONTEXT_BUDGET = 24_000;
/** Pemadatan otomatis berjalan sebelum kirim bila konteks melewati rasio ini dari anggaran. */
export const AUTO_COMPACT_RATIO = 0.9;
/** Jumlah pesan terbaru yang selalu dipertahankan apa adanya saat memadatkan. */
export const KEEP_RECENT = 4;
/** Saat memangkas ke anggaran, sisakan setidaknya ini. */
const MIN_KEPT = 2;

/** Estimasi kasar (sengaja konservatif): ~4 karakter per token, ditambah overhead per pesan. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
const PER_MESSAGE = 4;

export interface Entry {
  /** Indeks pada `items`. */
  index: number;
  role: "user" | "assistant";
  content: string;
}

/** Pesan yang layak dikirim ke model: setelah `upto`, bukan galat/catatan, dan tidak kosong. */
export function entriesAfter(items: ChatItem[], upto: number): Entry[] {
  const out: Entry[] = [];
  items.forEach((m, index) => {
    if (index >= upto && !m.error && !m.notice && m.text.trim()) out.push({ index, role: m.role, content: m.text });
  });
  return out;
}

export const entriesTokens = (entries: Entry[]) => entries.reduce((n, e) => n + estimateTokens(e.content) + PER_MESSAGE, 0);

export function contextTokens(items: ChatItem[], summary: ThreadSummary | null): number {
  return (summary ? estimateTokens(summary.text) : 0) + entriesTokens(entriesAfter(items, summary?.upto ?? 0));
}

/** Pengaman terakhir: buang pesan paling lama dari konteks yang DIKIRIM (pesan tersimpan tidak disentuh). */
export function trimToBudget(entries: Entry[], summaryTokens: number, budget = CONTEXT_BUDGET): Entry[] {
  const kept = [...entries];
  while (kept.length > MIN_KEPT && summaryTokens + entriesTokens(kept) > budget) kept.shift();
  return kept;
}

export const needsCompaction = (tokens: number, budget = CONTEXT_BUDGET) => tokens > budget * AUTO_COMPACT_RATIO;

/**
 * Rencana pemadatan: pesan lama diringkas, `keep` pesan terbaru dipertahankan.
 * `null` bila tidak ada yang layak diringkas.
 */
export function planCompaction(
  items: ChatItem[],
  summary: ThreadSummary | null,
  keep = KEEP_RECENT,
): { toSummarize: Entry[]; newUpto: number } | null {
  const entries = entriesAfter(items, summary?.upto ?? 0);
  if (entries.length <= keep) return null;
  return { toSummarize: entries.slice(0, entries.length - keep), newUpto: entries[entries.length - keep].index };
}
