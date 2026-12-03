import { computed, onBeforeUnmount, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type { ChatItem, Thread, ThreadMeta, ThreadSummary } from "../lib/chatTypes";
import { TITLE_LEGACY, TITLE_UNTITLED, normalizeStoredTitle } from "../lib/threadTitle";

/** Batas pesan per thread; menjaga berkas thread tetap kecil. */
export const MAX_ITEMS = 400;
const SAVE_MS = 400;

const newId = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const blank = (title = TITLE_UNTITLED, titleAuto = true): Thread => {
  const now = Date.now();
  return { id: newId(), title, titleAuto, createdAt: now, updatedAt: now, items: [], summary: null, summaryPrev: null };
};

export const deriveTitle = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 40 ? `${t.slice(0, 40).trimEnd()}…` : t || TITLE_UNTITLED;
};

const metaOf = (t: Thread): ThreadMeta => ({ id: t.id, title: t.title, titleAuto: t.titleAuto, updatedAt: t.updatedAt, count: t.items.length });

const summaryOrNull = (v: unknown): ThreadSummary | null => {
  const s = v as ThreadSummary | null;
  return s && typeof s.text === "string" && Number.isInteger(s.upto) && s.upto >= 0
    ? { text: s.text, upto: s.upto, at: Number(s.at) || 0, auto: !!s.auto }
    : null;
};

/** Rapikan data dari disk (bisa rusak atau dari versi lama). */
function normalize(raw: unknown, meta?: ThreadMeta): Thread | null {
  const r = raw as Partial<Thread> | null;
  if (!r || typeof r !== "object" || typeof r.id !== "string") return null;
  const items = Array.isArray(r.items) ? (r.items as ChatItem[]).filter((i) => i && typeof i.text === "string" && (i.role === "user" || i.role === "assistant")) : [];
  const now = Date.now();
  return {
    id: r.id,
    // Indeks adalah sumber kebenaran judul (rename pada thread yang tidak aktif hanya mengubah indeks).
    title: normalizeStoredTitle(meta?.title ?? (typeof r.title === "string" ? r.title : TITLE_UNTITLED)),
    titleAuto: meta?.titleAuto ?? r.titleAuto !== false,
    createdAt: Number(r.createdAt) || now,
    updatedAt: Number(r.updatedAt) || now,
    items,
    summary: summaryOrNull(r.summary),
    summaryPrev: summaryOrNull(r.summaryPrev),
  };
}

/** Sesi chat (thread) per presentasi: disimpan di `<deck>/.studio/threads/`. */
export function useThreads(id: () => string) {
  const metas = ref<ThreadMeta[]>([]);
  const activeId = ref("");
  const thread = ref<Thread | null>(null);
  const loaded = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;

  const sorted = computed(() => [...metas.value].sort((a, b) => b.updatedAt - a.updatedAt));
  const items = computed<ChatItem[]>(() => thread.value?.items ?? []);

  async function writeIndex() {
    await invoke("thread_index_save", { id: id(), json: JSON.stringify({ active: activeId.value, threads: metas.value }) });
  }
  async function writeThread(t: Thread) {
    await invoke("thread_save", { id: id(), tid: t.id, json: JSON.stringify(t) });
  }

  async function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!dirty || !thread.value) return;
    dirty = false;
    try {
      await Promise.all([writeThread(thread.value), writeIndex()]);
    } catch (e) {
      console.error("threads save:", e);
    }
  }
  function schedule() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_MS);
  }

  function syncMeta(t: Thread) {
    const m = metaOf(t);
    const i = metas.value.findIndex((x) => x.id === t.id);
    if (i >= 0) metas.value[i] = m;
    else metas.value.push(m);
  }

  /** Dipanggil setiap isi thread aktif berubah (pesan baru, ringkasan, dll.). */
  function touch() {
    const t = thread.value;
    if (!t) return;
    // Pangkas pesan tertua bila melewati batas; geser indeks ringkasan agar tetap menunjuk pesan yang sama.
    if (t.items.length > MAX_ITEMS) {
      const drop = t.items.length - MAX_ITEMS;
      t.items.splice(0, drop);
      for (const s of [t.summary, t.summaryPrev]) if (s) s.upto = Math.max(0, s.upto - drop);
    }
    if (t.titleAuto) {
      const first = t.items.find((i) => i.role === "user");
      if (first) t.title = deriveTitle(first.text);
    }
    t.updatedAt = Date.now();
    syncMeta(t);
    schedule();
  }

  async function load() {
    loaded.value = false;
    try {
      const rawIndex = await invoke<string | null>("thread_index_load", { id: id() });
      if (rawIndex) {
        const idx = JSON.parse(rawIndex) as { active?: string; threads?: ThreadMeta[] };
        metas.value = Array.isArray(idx.threads)
          ? idx.threads.filter((m) => m && typeof m.id === "string").map((m) => ({ ...m, title: normalizeStoredTitle(String(m.title ?? "")) }))
          : [];
        const wanted = metas.value.find((m) => m.id === idx.active) ?? sorted.value[0];
        const raw = wanted ? await invoke<string | null>("thread_load", { id: id(), tid: wanted.id }) : null;
        const t = raw ? normalize(JSON.parse(raw), wanted) : null;
        if (t) {
          thread.value = t;
          activeId.value = t.id;
        } else {
          if (wanted) metas.value = metas.value.filter((m) => m.id !== wanted.id);
          await startFresh();
        }
      } else {
        await migrate();
      }
    } catch (e) {
      console.error("threads load:", e);
      metas.value = [];
      await startFresh();
    }
    loaded.value = true;
  }

  async function startFresh(title = TITLE_UNTITLED) {
    const t = blank(title);
    thread.value = t;
    activeId.value = t.id;
    syncMeta(t);
    dirty = true;
    await flush();
  }

  /** Pertama kali: chat lama (`chat.json`) menjadi thread pertama. */
  async function migrate() {
    let legacy: ChatItem[] = [];
    let had = false;
    try {
      const raw = await invoke<string | null>("chat_load", { id: id() });
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          legacy = arr;
          had = legacy.length > 0;
        }
      }
    } catch {
      /* chat lama rusak: abaikan */
    }
    const t = blank(had ? TITLE_LEGACY : TITLE_UNTITLED, !had);
    t.items = legacy;
    thread.value = t;
    activeId.value = t.id;
    metas.value = [];
    syncMeta(t);
    dirty = true;
    await flush();
    if (had && !dirty) await invoke("chat_retire_legacy", { id: id() }).catch(() => {});
  }

  /** Thread baru; bila thread aktif masih kosong, pakai itu saja. */
  async function create() {
    if (thread.value && thread.value.items.length === 0) return;
    await flush();
    const t = blank();
    thread.value = t;
    activeId.value = t.id;
    syncMeta(t);
    dirty = true;
    await flush();
  }

  async function switchTo(tid: string) {
    if (tid === activeId.value) return;
    await flush();
    let t: Thread | null = null;
    try {
      const raw = await invoke<string | null>("thread_load", { id: id(), tid });
      t = raw ? normalize(JSON.parse(raw), metas.value.find((m) => m.id === tid)) : null;
    } catch (e) {
      console.error("thread load:", e);
    }
    if (!t) {
      metas.value = metas.value.filter((m) => m.id !== tid); // berkasnya hilang
      dirty = true;
      await writeIndex().catch(() => {});
      return;
    }
    thread.value = t;
    activeId.value = tid;
    dirty = true;
    await flush();
  }

  async function rename(tid: string, title: string) {
    const clean = title.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!clean) return;
    const m = metas.value.find((x) => x.id === tid);
    if (!m) return;
    m.title = clean;
    m.titleAuto = false;
    if (thread.value?.id === tid) {
      thread.value.title = clean;
      thread.value.titleAuto = false;
    }
    dirty = !!thread.value;
    if (!dirty) await writeIndex().catch(() => {});
    else await flush();
    await writeIndex().catch(() => {});
  }

  async function remove(tid: string) {
    await invoke("thread_delete", { id: id(), tid });
    metas.value = metas.value.filter((m) => m.id !== tid);
    if (tid !== activeId.value) {
      await writeIndex().catch(() => {});
      return;
    }
    clearTimeout(timer);
    dirty = false;
    const next = sorted.value[0];
    if (next) {
      activeId.value = ""; // paksa switchTo memuat
      await switchTo(next.id);
    } else {
      await startFresh();
    }
  }

  onBeforeUnmount(() => {
    void flush();
  });

  return { metas: sorted, activeId, thread, items, loaded, load, create, switchTo, rename, remove, touch, flush };
}
