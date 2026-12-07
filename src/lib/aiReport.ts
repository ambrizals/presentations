import type { SlideChange } from "@/lib/slideDiff";

/** Laporan satu balasan AI yang mengubah deck, ditampilkan di tampilan AI. */
export interface AiReport {
  /** Penjelasan hangat dari AI, tanpa saran langkah berikutnya. */
  summary: string;
  /** Kalimat pengantar saran (mis. "Langkah berikutnya:"); kosong bila AI tidak menulisnya. */
  lead: string;
  suggestions: string[];
  changes: SlideChange[];
  assets: string[];
  meta: boolean;
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+(.+?)\s*$/;
const MAX_SUGGESTIONS = 4;
const MAX_SUGGESTION_LEN = 140;

/**
 * Pisahkan penjelasan AI menjadi ringkasan, kalimat pengantar, dan 1-4 saran (butir terakhir di akhir teks).
 * Bila format tidak cocok (tanpa butir di akhir, terlalu banyak, terlalu panjang) seluruh teks jadi ringkasan.
 */
export function splitReply(text: string): Pick<AiReport, "summary" | "lead" | "suggestions"> {
  const lines = text.trim().split("\n");
  const bullets: string[] = [];
  let end = lines.length;
  while (end > 0) {
    const m = BULLET.exec(lines[end - 1]);
    if (!m) break;
    bullets.unshift(m[1]);
    end--;
  }
  const plain = { summary: text.trim(), lead: "", suggestions: [] as string[] };
  if (!bullets.length || bullets.length > MAX_SUGGESTIONS || bullets.some((b) => b.length > MAX_SUGGESTION_LEN)) return plain;
  const head = lines.slice(0, end).join("\n").trimEnd();
  if (!head) return plain;
  const paragraphs = head.split(/\n\s*\n/);
  const last = paragraphs[paragraphs.length - 1].trim();
  // Pengantar = baris terakhir sebelum butir bila berakhir ":" (bisa sepenggal dengan paragraf ringkasan).
  const lastLine = last.split("\n").pop()!.trim();
  if (lastLine.endsWith(":")) {
    const rest = head.slice(0, head.lastIndexOf(lastLine)).trim();
    return { summary: rest, lead: lastLine.replace(/:$/, "").trim(), suggestions: bullets };
  }
  return { summary: head, lead: "", suggestions: bullets };
}

export function buildReport(explanation: string, changes: SlideChange[], assets: string[], meta: boolean): AiReport {
  return { ...splitReply(explanation), changes, assets, meta };
}
