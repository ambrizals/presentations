import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { t } from "../i18n";
import { errorText } from "../lib/errors";
import { confirmAction } from "../lib/dialog";

/** `unsaved` = ada perubahan yang belum ditulis ke disk karena auto save mati (preview memakai draft di memori). */
export type SaveStatus = "saved" | "dirty" | "saving" | "unsaved" | "error";

interface DeckData {
  html: string;
  meta: string;
}

const AUTOSAVE_MS = 700;
/** Auto save mati: draft di memori untuk preview diperbarui lebih cepat karena tidak menyentuh disk. */
const DRAFT_MS = 300;

/**
 * Buffer + penyimpanan satu presentasi. Sumber kebenaran = disk.
 * `autosave` aktif: buffer ditulis ke disk otomatis (debounce). Mati: perubahan hanya menjadi draft
 * di memori (preview tetap live) dan baru ditulis lewat `save()`.
 */
export function useDeck(id: () => string, autosave: Ref<boolean> = ref(true)) {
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

  const dirty = computed(() => status.value === "dirty" || status.value === "saving" || status.value === "unsaved");
  /** Draft di memori backend sedang berbeda dari disk. */
  let draftActive = false;
  const hasUnsaved = () => html.value !== diskHtml || meta.value !== diskMeta;

  async function load() {
    loadError.value = null;
    try {
      // Draft di backend bertahan saat webview dimuat ulang, sedangkan buffer ini baru: mulai dari disk.
      await invoke("deck_draft_clear", { id: id() }).catch(() => {});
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
      draftActive = false; // deck_write membuang draft di backend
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

  /** Auto save mati: tulis `index.html` ke draft di memori saja; preview/thumbnail ikut diperbarui. */
  async function pushDraft() {
    clearTimeout(htmlTimer);
    htmlTimer = undefined;
    const value = html.value;
    try {
      if (value === diskHtml) {
        // Kembali sama dengan disk (mis. undo ke versi tersimpan): buang draft, preview kembali ke disk.
        if (draftActive) await invoke("deck_draft_clear", { id: id() });
      } else {
        await invoke("deck_draft_set", { id: id(), html: value });
      }
      draftActive = value !== diskHtml;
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

  /** Jadwalkan penyimpanan HTML sesuai mode: ke disk (auto save) atau ke draft (manual). */
  function persistHtml(immediate: boolean) {
    clearTimeout(htmlTimer);
    const run = autosave.value ? flushHtml : pushDraft;
    if (immediate) {
      htmlTimer = undefined;
      void run();
    } else {
      htmlTimer = window.setTimeout(run, autosave.value ? AUTOSAVE_MS : DRAFT_MS);
    }
  }

  function settle() {
    if (htmlTimer === undefined && metaTimer === undefined && !hasUnsaved()) {
      status.value = "saved";
      saveError.value = null;
    } else if (status.value !== "error") {
      status.value = autosave.value ? "dirty" : "unsaved";
    }
  }

  const editedStatus = (): SaveStatus => (autosave.value ? "dirty" : "unsaved");

  function editHtml(value: string) {
    reloadPending = true;
    html.value = value;
    status.value = editedStatus();
    persistHtml(false);
  }

  function editMeta(value: string) {
    meta.value = value;
    status.value = editedStatus();
    clearTimeout(metaTimer);
    metaTimer = undefined;
    // Meta tidak disajikan ke iframe, jadi tanpa draft: manual = menunggu `save()`.
    if (autosave.value) metaTimer = window.setTimeout(flushMeta, AUTOSAVE_MS);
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
    status.value = editedStatus();
    reloadPending ||= reload;
    persistHtml(reload);
  }

  /** Urungkan/ulangi edit visual. Memuat ulang preview. */
  function undo(): boolean {
    const prev = undoStack.pop();
    if (prev === undefined) return false;
    redoStack.push(html.value);
    syncUndo();
    html.value = prev;
    status.value = editedStatus();
    reloadPending = true;
    persistHtml(true);
    return true;
  }
  function redo(): boolean {
    const next = redoStack.pop();
    if (next === undefined) return false;
    undoStack.push(html.value);
    syncUndo();
    html.value = next;
    status.value = editedStatus();
    reloadPending = true;
    persistHtml(true);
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
    if (draftActive) {
      draftActive = false;
      void invoke("deck_draft_clear", { id: id() });
    }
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

  /**
   * Selesaikan penyimpanan yang sudah dijadwalkan: auto save menulis ke disk, mode manual hanya
   * memperbarui draft. Tidak pernah menulis perubahan manual yang belum disimpan; itu urusan `save()`.
   */
  async function flush() {
    if (htmlTimer !== undefined) await (autosave.value ? flushHtml() : pushDraft());
    if (metaTimer !== undefined) await flushMeta();
  }

  /** Simpan sekarang ke disk (Cmd/Ctrl+S, tombol Simpan, atau menyalakan auto save). Berlaku di kedua mode. */
  async function save() {
    clearTimeout(htmlTimer);
    htmlTimer = undefined;
    clearTimeout(metaTimer);
    metaTimer = undefined;
    await flushHtml();
    await flushMeta();
    // Buffer kembali sama dengan disk tetapi draft lama masih ada: buang agar preview membaca disk.
    if (draftActive && html.value === diskHtml) {
      draftActive = false;
      void invoke("deck_draft_clear", { id: id() });
    }
  }

  /**
   * Pastikan disk sudah memuat semua perubahan sebelum aksi yang membacanya (presentasi, AI, pulihkan riwayat).
   * Auto save mati dengan perubahan tertunda: tanya dulu; `false` = pengguna membatalkan atau gagal menyimpan.
   */
  async function ensureSaved(): Promise<boolean> {
    if (!autosave.value && hasUnsaved()) {
      const ok = await confirmAction(t("studio.saveFirst.message"), {
        title: t("studio.saveFirst.title"),
        okLabel: t("studio.saveFirst.ok"),
      });
      if (!ok) return false;
      await save();
      return status.value !== "error";
    }
    await flush();
    return true;
  }

  // Mengubah mode di tengah jalan: menyalakan = simpan yang tertunda; mematikan = edit yang
  // terjadwal untuk disk menjadi draft (konsisten dengan mode baru).
  watch(autosave, (on) => {
    if (on) {
      if (hasUnsaved()) void save();
    } else {
      clearTimeout(metaTimer);
      metaTimer = undefined;
      if (htmlTimer !== undefined) void pushDraft();
      else if (hasUnsaved()) status.value = "unsaved";
    }
  });

  onBeforeUnmount(() => {
    clearTimeout(htmlTimer);
    clearTimeout(metaTimer);
    if (autosave.value) {
      // Simpan sisa buffer kotor tanpa menunggu.
      if (html.value !== diskHtml && conflict.value === null) {
        void invoke("deck_write", { id: id(), html: html.value, source: "manual" });
      }
    } else if (draftActive) {
      // Pengguna sudah ditanya (atau memilih Buang): draft tidak boleh bocor ke sesi berikutnya.
      void invoke("deck_draft_clear", { id: id() });
    }
  });

  return {
    html, meta, loaded, loadError, status, saveError, previewKey, savedKey, conflict, dirty, canUndo, canRedo,
    load, editHtml, applyEdit, undo, redo, editMeta, adoptHtml, onDiskChanged, acceptExternal, keepMine, flush,
    save, ensureSaved, hasUnsaved,
  };
}
