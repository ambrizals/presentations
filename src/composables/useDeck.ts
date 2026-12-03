import { computed, onBeforeUnmount, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { t } from "../i18n";
import { errorText } from "../lib/errors";

export type SaveStatus = "saved" | "dirty" | "saving" | "error";

interface DeckData {
  html: string;
  meta: string;
}

const AUTOSAVE_MS = 700;

/** Buffer + penyimpanan satu presentasi. Sumber kebenaran = disk; buffer disimpan otomatis. */
export function useDeck(id: () => string) {
  const html = ref("");
  const meta = ref("{}");
  const loaded = ref(false);
  const loadError = ref<string | null>(null);
  const status = ref<SaveStatus>("saved");
  const saveError = ref<string | null>(null);
  /** Naik setiap kali isi di disk berubah; dipakai untuk memuat ulang preview. */
  const previewKey = ref(0);
  /** Naik setiap kali isi berhasil ditulis ke disk (juga edit tanpa reload); dipakai thumbnail. */
  const savedKey = ref(0);
  /** Isi disk yang berbeda dari buffer kotor (perubahan eksternal). */
  const conflict = ref<string | null>(null);

  let diskHtml = "";
  let diskMeta = "{}";
  let htmlTimer: number | undefined;
  // Edit gaya sudah tampak di iframe; hanya edit lain yang perlu memuat ulang preview.
  let reloadPending = false;
  const undoStack: string[] = [];
  const redoStack: string[] = [];
  const UNDO_MAX = 50;
  const canUndo = ref(false);
  const canRedo = ref(false);
  const syncUndo = () => {
    canUndo.value = undoStack.length > 0;
    canRedo.value = redoStack.length > 0;
  };
  let metaTimer: number | undefined;

  const dirty = computed(() => status.value === "dirty" || status.value === "saving");

  async function load() {
    loadError.value = null;
    try {
      const d = await invoke<DeckData>("deck_read", { id: id() });
      html.value = diskHtml = d.html;
      meta.value = diskMeta = d.meta;
      loaded.value = true;
      status.value = "saved";
      previewKey.value++;
      savedKey.value++;
    } catch (e) {
      loadError.value = errorText(e);
    }
  }

  async function flushHtml() {
    clearTimeout(htmlTimer);
    htmlTimer = undefined;
    const value = html.value;
    if (value === diskHtml) return settle();
    status.value = "saving";
    try {
      await invoke("deck_write", { id: id(), html: value, source: "manual" });
      diskHtml = value;
      saveError.value = null;
      savedKey.value++;
      if (reloadPending) previewKey.value++;
      reloadPending = false;
    } catch (e) {
      saveError.value = errorText(e);
      status.value = "error";
      return;
    }
    settle();
  }

  async function flushMeta() {
    clearTimeout(metaTimer);
    metaTimer = undefined;
    const value = meta.value;
    if (value === diskMeta) return settle();
    try {
      JSON.parse(value);
    } catch (e) {
      saveError.value = t("studio.metaInvalid", { message: e instanceof Error ? e.message : String(e) });
      status.value = "error";
      return;
    }
    status.value = "saving";
    try {
      await invoke("deck_update_meta", { id: id(), meta: value });
      diskMeta = value;
      saveError.value = null;
    } catch (e) {
      saveError.value = errorText(e);
      status.value = "error";
      return;
    }
    settle();
  }

  function settle() {
    if (htmlTimer === undefined && metaTimer === undefined && html.value === diskHtml && meta.value === diskMeta) {
      status.value = "saved";
      saveError.value = null;
    } else if (status.value !== "error") {
      status.value = "dirty";
    }
  }

  function editHtml(value: string) {
    reloadPending = true;
    html.value = value;
    status.value = "dirty";
    clearTimeout(htmlTimer);
    htmlTimer = window.setTimeout(flushHtml, AUTOSAVE_MS);
  }

  function editMeta(value: string) {
    meta.value = value;
    status.value = "dirty";
    clearTimeout(metaTimer);
    metaTimer = window.setTimeout(flushMeta, AUTOSAVE_MS);
  }

  /**
   * Edit dari editor visual. `reload=false` untuk edit yang sudah tampil di iframe (gaya/teks);
   * `true` untuk edit struktur (slide, sisip/hapus elemen) yang memuat ulang preview segera.
   */
  let lastKey = "";
  let lastAt = 0;
  function applyEdit(next: string, reload: boolean, coalesce?: string) {
    if (next === html.value) return;
    const now = Date.now();
    // Geser slider/stepper beruntun pada kontrol yang sama dihitung satu langkah undo.
    const merge = !!coalesce && coalesce === lastKey && now - lastAt < 1000 && undoStack.length > 0;
    lastKey = coalesce ?? "";
    lastAt = now;
    if (!merge) {
      undoStack.push(html.value);
      if (undoStack.length > UNDO_MAX) undoStack.shift();
    }
    redoStack.length = 0;
    syncUndo();
    html.value = next;
    status.value = "dirty";
    clearTimeout(htmlTimer);
    reloadPending ||= reload;
    if (reload) void flushHtml();
    else htmlTimer = window.setTimeout(flushHtml, AUTOSAVE_MS);
  }

  /** Urungkan/ulangi edit visual. Memuat ulang preview. */
  function undo(): boolean {
    const prev = undoStack.pop();
    if (prev === undefined) return false;
    redoStack.push(html.value);
    syncUndo();
    html.value = prev;
    status.value = "dirty";
    reloadPending = true;
    void flushHtml();
    return true;
  }
  function redo(): boolean {
    const next = redoStack.pop();
    if (next === undefined) return false;
    undoStack.push(html.value);
    syncUndo();
    html.value = next;
    status.value = "dirty";
    reloadPending = true;
    void flushHtml();
    return true;
  }

  /** Isi baru yang SUDAH ditulis ke disk oleh backend (hasil AI / restore). */
  function adoptHtml(value: string) {
    undoStack.length = 0;
    redoStack.length = 0;
    syncUndo();
    reloadPending = false;
    clearTimeout(htmlTimer);
    htmlTimer = undefined;
    html.value = diskHtml = value;
    conflict.value = null;
    previewKey.value++;
    settle();
  }

  /** Dipanggil saat watcher melaporkan perubahan file di disk. */
  async function onDiskChanged() {
    let d: DeckData;
    try {
      d = await invoke<DeckData>("deck_read", { id: id() });
    } catch {
      return;
    }
    if (d.html === diskHtml && d.meta === diskMeta) return; // tulisan kita sendiri
    if (d.html !== diskHtml) {
      if (html.value !== diskHtml) {
        conflict.value = d.html; // buffer kotor: biarkan pengguna memilih
      } else {
        html.value = diskHtml = d.html;
        undoStack.length = 0;
        redoStack.length = 0;
        syncUndo();
        previewKey.value++;
        savedKey.value++;
      }
    }
    if (d.meta !== diskMeta) {
      if (meta.value === diskMeta) meta.value = diskMeta = d.meta;
    }
    settle();
  }

  function acceptExternal() {
    if (conflict.value !== null) adoptHtml(conflict.value);
  }

  function keepMine() {
    conflict.value = null;
    // Buffer kita menimpa disk pada autosave berikutnya.
    editHtml(html.value);
    void flushHtml();
  }

  /** Simpan semua perubahan tertunda (dipanggil sebelum keluar / sebelum AI menulis). */
  async function flush() {
    if (htmlTimer !== undefined) await flushHtml();
    if (metaTimer !== undefined) await flushMeta();
  }

  onBeforeUnmount(() => {
    clearTimeout(htmlTimer);
    clearTimeout(metaTimer);
    // Simpan sisa buffer kotor tanpa menunggu.
    if (html.value !== diskHtml && conflict.value === null) {
      void invoke("deck_write", { id: id(), html: html.value, source: "manual" });
    }
  });

  return {
    html, meta, loaded, loadError, status, saveError, previewKey, savedKey, conflict, dirty, canUndo, canRedo,
    load, editHtml, applyEdit, undo, redo, editMeta, adoptHtml, onDiskChanged, acceptExternal, keepMine, flush,
  };
}
