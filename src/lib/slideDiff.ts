import { parseDeck, type SlideInfo } from "@/lib/deckSource";

export interface SlideChange {
  kind: "added" | "changed" | "removed";
  /** Posisi slide (dari 0): pada deck baru untuk added/changed, pada deck lama untuk removed. */
  index: number;
  title: string;
}

const keyOf = (s: SlideInfo) => (s.id ? `#${s.id}` : `t:${s.title}`);

/**
 * Apa yang berubah antara dua versi deck (hanya membaca `section.slide`, tidak menulis ulang HTML).
 * Slide dicocokkan lewat `id`, atau judul bila tanpa id; yang cocok tetapi isinya berbeda = changed.
 * Hasil terurut: added/changed menurut posisi baru, lalu removed.
 */
export function slideDiff(beforeHtml: string, afterHtml: string): SlideChange[] {
  let before: SlideInfo[];
  let after: SlideInfo[];
  try {
    before = parseDeck(beforeHtml).slides;
    after = parseDeck(afterHtml).slides;
  } catch {
    return [];
  }
  const free = new Map<string, SlideInfo[]>();
  for (const s of before) free.set(keyOf(s), [...(free.get(keyOf(s)) ?? []), s]);
  const out: SlideChange[] = [];
  for (const s of after) {
    const match = free.get(keyOf(s))?.shift();
    if (!match) out.push({ kind: "added", index: s.index, title: s.title });
    else if (match.sig !== s.sig) out.push({ kind: "changed", index: s.index, title: s.title });
  }
  const gone = [...free.values()].flat().sort((a, b) => a.index - b.index);
  for (const s of gone) out.push({ kind: "removed", index: s.index, title: s.title });
  return out;
}
