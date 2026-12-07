import { computed, onBeforeUnmount, ref } from "vue";
import { Channel, invoke } from "@tauri-apps/api/core";

import type { ChatItem, ChatMode } from "../lib/chatTypes";
import { currentLocale, t } from "../i18n";
import { errorText, type CodedError } from "../lib/errors";
import {
  CONTEXT_BUDGET, contextTokens, entriesAfter, estimateTokens, needsCompaction, planCompaction, trimToBudget,
} from "../lib/context";
import type { useThreads } from "./useThreads";

export type { ChatItem, ChatMode } from "../lib/chatTypes";

type AiEvent =
  | { type: "delta"; text: string }
  | { type: "done"; explanation: string; html: string | null; assets: string[]; error: CodedError | null };

interface Snapshot {
  name: string;
  source: string;
  ts: number;
}

interface DeckHandle {
  /** Pastikan disk memuat semua perubahan (bertanya bila auto save mati); `false` = batal. */
  ensureSaved: () => Promise<boolean>;
  adoptHtml: (html: string) => void;
}

/**
 * Bagian balasan yang layak tampil di chat. Pada mode Ubah, dokumen HTML dan file aset yang
 * mengalir setelah penjelasan disembunyikan; hanya penjelasannya yang diketik.
 */
export function visibleText(raw: string, mode: ChatMode): string {
  if (mode === "ask") return raw;
  const fence = raw.search(/(^|\n)```(html|file:)/i);
  if (fence >= 0) return raw.slice(0, fence).trimEnd();
  // Pagar yang baru separuh datang (mis. "``" atau "```ht") jangan sempat berkedip.
  const tail = raw.match(/(^|\n)(`{1,3})([a-z:]*)$/i);
  if (tail) {
    const word = tail[3].toLowerCase();
    const head = raw.slice(0, raw.length - (tail[0].length - tail[1].length));
    // Di dalam blok kode biasa, "```" di ujung adalah penutup, bukan awal pagar html/file.
    const insideFence = (head.match(/(^|\n)```/g) ?? []).length % 2 === 1;
    if (!insideFence && ("html".startsWith(word) || "file:".startsWith(word))) return head.trimEnd();
  }
  return raw;
}

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function useAiChat(id: () => string, deck: DeckHandle, threads: ReturnType<typeof useThreads>) {
  /** Pesan thread aktif (array reaktif milik thread). */
  const items = threads.items;
  const compacting = ref(false);
  /** Pesan singkat sementara (mis. "Belum ada yang perlu dipadatkan"). */
  const flash = ref<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const say = (msg: string) => {
    flash.value = msg;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash.value = null), 4000);
  };
  const busy = ref(false);
  /** Teks jawaban yang sedang "diketik" (null bila tidak ada generate berjalan). */
  const live = ref<string | null>(null);
  let raw = "";
  let target = "";
  let raf = 0;
  let drainWaiters: (() => void)[] = [];

  function tick() {
    const cur = live.value ?? "";
    if (cur.length < target.length) {
      // Makin banyak antrean, makin cepat mengetik; selalu mengejar secara halus.
      let next = cur.length + Math.max(1, Math.ceil((target.length - cur.length) / 18));
      const c = target.charCodeAt(next - 1);
      if (c >= 0xd800 && c <= 0xdbff && next < target.length) next++; // jangan potong pasangan surrogate
      live.value = target.slice(0, next);
    } else if (drainWaiters.length) {
      drainWaiters.forEach((r) => r());
      drainWaiters = [];
    }
    raf = requestAnimationFrame(tick);
  }
  function startTyping() {
    raw = target = "";
    live.value = "";
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }
  function stopTyping() {
    cancelAnimationFrame(raf);
    drainWaiters.forEach((r) => r());
    drainWaiters = [];
    live.value = null;
  }
  /** Tunggu sampai ketikan menyusul seluruh teks yang sudah diterima. */
  function drain(): Promise<void> {
    if ((live.value ?? "").length >= target.length) return Promise.resolve();
    return new Promise((resolve) => drainWaiters.push(resolve));
  }
  let requestId: string | null = null;
  /** Stop ditekan; dicek di titik-titik sebelum `ai_generate` berjalan (kompaksi otomatis, dll). */
  let cancelRequested = false;
  /** Prompt yang dibatalkan, untuk dikembalikan ke textbox; `seq` agar prompt identik tetap memicu pembaruan. */
  const draft = ref<{ text: string; mode: ChatMode; seq: number } | null>(null);
  let draftSeq = 0;
  const giveBack = (text: string, mode: ChatMode) => (draft.value = { text, mode, seq: ++draftSeq });

  const persist = () => threads.touch();

  const summary = computed(() => threads.thread.value?.summary ?? null);

  /** Pemakaian konteks percakapan untuk meter di header. */
  const context = computed(() => {
    const used = contextTokens(items.value, summary.value);
    const upto = summary.value?.upto ?? 0;
    return {
      tokens: used,
      budget: CONTEXT_BUDGET,
      percent: Math.min(100, Math.round((used / CONTEXT_BUDGET) * 100)),
      summarized: summary.value ? entriesAfterCount(upto) : 0,
      active: entriesAfter(items.value, upto).length,
      canCompact: planCompaction(items.value, summary.value) !== null,
    };
  });
  /** Jumlah pesan layak-kirim yang sudah diringkas. */
  function entriesAfterCount(upto: number) {
    return entriesAfter(items.value, 0).filter((e) => e.index < upto).length;
  }

  /** Riwayat yang dikirim: hanya pesan setelah ringkasan, dipangkas ke anggaran sebagai pengaman terakhir. */
  function history(): { role: string; content: string }[] {
    const entries = entriesAfter(items.value, summary.value?.upto ?? 0);
    const sumTokens = summary.value ? estimateTokens(summary.value.text) : 0;
    return trimToBudget(entries, sumTokens).map((e) => ({ role: e.role, content: e.content }));
  }

  /** Ringkas pesan lama (kumulatif), pertahankan beberapa pesan terbaru. Mengembalikan true bila berhasil. */
  async function compact(auto = false): Promise<boolean> {
    const th = threads.thread.value;
    if (!th || compacting.value) return false;
    const plan = planCompaction(th.items, th.summary);
    if (!plan) {
      if (!auto) say(t("chat.notices.nothingToCompact"));
      return false;
    }
    compacting.value = true;
    try {
      const text = await invoke<string>("ai_compact", {
        summary: th.summary?.text ?? null,
        messages: plan.toSummarize.map((e) => ({ role: e.role, content: e.content })),
      });
      th.summaryPrev = th.summary;
      th.summary = { text, upto: plan.newUpto, at: Date.now(), auto };
      persist();
      return true;
    } catch (e) {
      if (!auto) say(t("chat.notices.compactFailed", { error: errorText(e) }));
      throw e;
    } finally {
      compacting.value = false;
    }
  }

  /** Kembalikan ke ringkasan sebelumnya (atau tanpa ringkasan). Pesan asli tidak pernah dihapus. */
  function undoCompact() {
    const th = threads.thread.value;
    if (!th || !th.summary) return;
    th.summary = th.summaryPrev;
    th.summaryPrev = null;
    persist();
  }

  /** Sebelum kirim: padatkan otomatis bila konteks melewati batas; bila gagal, kirim riwayat terpangkas. */
  async function ensureBudget() {
    if (!needsCompaction(contextTokens(items.value, summary.value))) return;
    try {
      await compact(true);
    } catch (e) {
      items.value.push({
        id: uid(), ts: Date.now(), role: "assistant", text: "",
        notice: t("chat.notices.autoCompactFailed", { error: errorText(e) }),
      });
    }
  }

  /**
   * `replaceFrom`: buang pesan mulai indeks itu (prompt lama + balasannya) tepat sebelum mengirim, dipakai
   * "Kirim ulang". Dilakukan setelah penyimpanan berhasil agar kegagalan simpan tidak menghapus riwayat.
   */
  async function send(prompt: string, mode: ChatMode = "edit", opts: { replaceFrom?: number } = {}) {
    const text = prompt.trim();
    if (!text || busy.value) return;
    // AI membaca index.html dari disk: perubahan manual yang belum disimpan harus disimpan dulu.
    if (!(await deck.ensureSaved())) return;
    if (busy.value) return;
    busy.value = true;
    cancelRequested = false;
    startTyping();
    if (opts.replaceFrom !== undefined) items.value.splice(opts.replaceFrom);
    await ensureBudget();
    if (cancelRequested) {
      // Dibatalkan sebelum permintaan dikirim: tidak ada yang perlu dibuang selain status sibuk.
      stopTyping();
      busy.value = false;
      giveBack(text, mode);
      persist();
      return;
    }
    const hist = history();
    const summaryText = summary.value?.text ?? null;
    const userItem: ChatItem = { id: uid(), ts: Date.now(), role: "user", text, mode };
    items.value.push(userItem);
    persist();
    const rid = (requestId = uid());
    try {
      const channel = new Channel<AiEvent>();
      const done = new Promise<void>((resolve) => {
        channel.onmessage = async (ev) => {
          if (ev.type === "delta") {
            raw += ev.text;
            target = visibleText(raw, mode);
            return;
          }
          if (ev.error?.code === "ai.cancelled") {
            // Dibatalkan pengguna: prompt pindah kembali ke textbox, tidak ada balasan galat. File tidak berubah.
            stopTyping();
            const at = items.value.findIndex((x) => x.id === userItem.id);
            if (at >= 0) items.value.splice(at, 1);
            giveBack(text, mode);
          } else if (ev.error) {
            stopTyping();
            items.value.push({ id: uid(), ts: Date.now(), role: "assistant", text: ev.explanation, error: errorText(ev.error), retry: text, retryMode: mode });
          } else if (!ev.html) {
            // Jawaban/diskusi: tidak ada perubahan pada presentasi.
            await drain();
            stopTyping();
            items.value.push({ id: uid(), ts: Date.now(), role: "assistant", text: ev.explanation || t("chat.notices.noAnswer") });
          } else {
            await drain();
            deck.adoptHtml(ev.html);
            let undoName: string | undefined;
            try {
              const h = await invoke<Snapshot[]>("deck_history", { id: id() });
              undoName = h.find((s) => s.source === "ai")?.name;
            } catch { /* riwayat tidak wajib */ }
            stopTyping();
            const extra = ev.assets.length ? `\n\n${t("chat.notices.filesCreated", { files: ev.assets.join(", ") })}` : "";
            items.value.push({
              id: uid(), ts: Date.now(), role: "assistant", text: (ev.explanation || t("chat.notices.done")) + extra,
              applied: true, undoName,
            });
          }
          resolve();
        };
      });
      await invoke("ai_generate", { id: id(), requestId: rid, history: hist, prompt: text, mode, summary: summaryText, lang: currentLocale(), onEvent: channel });
      await done;
    } catch (e) {
      items.value.push({ id: uid(), ts: Date.now(), role: "assistant", text: "", error: errorText(e), retry: text, retryMode: mode });
    } finally {
      stopTyping();
      busy.value = false;
      requestId = null;
      persist();
    }
  }

  async function cancel() {
    if (busy.value) cancelRequested = true;
    if (requestId) await invoke("ai_cancel", { requestId });
  }

  /** Indeks prompt terakhir bila bisa dikirim ulang, selain itu -1. Prompt yang sudah diringkas tidak bisa dipotong. */
  const resendIndex = computed(() => {
    if (busy.value) return -1;
    for (let i = items.value.length - 1; i >= 0; i--) {
      if (items.value[i].role !== "user") continue;
      return summary.value && summary.value.upto > i ? -1 : i;
    }
    return -1;
  });

  /** Kirim ulang prompt terakhir apa adanya; balasan lama untuknya dibuang. Edit yang sudah diterapkan tetap. */
  async function resend() {
    const at = resendIndex.value;
    if (at < 0) return;
    const it = items.value[at];
    await send(it.text, it.mode ?? "edit", { replaceFrom: at });
  }

  async function undo(item: ChatItem) {
    if (!item.undoName || item.undone) return;
    try {
      if (!(await deck.ensureSaved())) return;
      const html = await invoke<string>("deck_restore", { id: id(), name: item.undoName });
      deck.adoptHtml(html);
      item.undone = true;
      persist();
    } catch (e) {
      items.value.push({ id: uid(), ts: Date.now(), role: "assistant", text: "", error: t("chat.notices.undoFailed", { error: errorText(e) }) });
    }
  }

  onBeforeUnmount(() => {
    cancel();
    clearTimeout(flashTimer);
  });

  return { items, busy, live, compacting, flash, context, summary, draft, resendIndex, send, resend, cancel, undo, compact: () => compact(false).catch(() => false), undoCompact };
}
