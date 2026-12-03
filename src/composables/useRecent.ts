import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { errorText } from "../lib/errors";
import { confirmAction } from "../lib/dialog";
import { t } from "../i18n";

/** Satu entri riwayat (dari `recent_list`). `id` buram: dipakai di route, `slide://` dan state. */
export interface Presentation {
  id: string;
  path: string;
  title: string;
  description?: string;
  author?: string;
  date?: string;
  thumbnail?: string;
  /** Folder sudah dipindah/dihapus; entri tetap tampil agar bisa dihapus dari riwayat. */
  missing: boolean;
  last_opened_ms: number;
}

export interface OpenedDeck {
  id: string;
  title: string;
}

// State modul-level agar dipakai bersama antar view (Home dan menu "Terbaru" di title bar).
const items = ref<Presentation[]>([]);
const error = ref<string | null>(null);
const loading = ref(false);

async function refresh() {
  loading.value = true;
  error.value = null;
  try {
    items.value = await invoke<Presentation[]>("recent_list");
  } catch (e) {
    items.value = [];
    error.value = errorText(e);
  } finally {
    loading.value = false;
  }
}

/** Dialog pilih folder; `null` jika dibatalkan. */
async function pickFolder(title: string): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, title });
  return typeof picked === "string" ? picked : null;
}

/** Pilih folder deck lalu buka. Mengembalikan id, atau `null` jika dibatalkan/gagal (lihat `error`). */
async function openFolder(): Promise<string | null> {
  const picked = await pickFolder(t("home.openTitle"));
  if (!picked) return null;
  error.value = null;
  try {
    const opened = await invoke<OpenedDeck>("deck_open", { path: picked });
    await refresh();
    return opened.id;
  } catch (e) {
    error.value = errorText(e);
    return null;
  }
}

async function remove(item: Presentation) {
  const ok = await confirmAction(t("home.removeConfirm", { title: item.title }), {
    title: t("home.removeTitle"),
    okLabel: t("home.removeOk"),
  });
  if (!ok) return;
  try {
    await invoke("recent_remove", { id: item.id });
  } catch (e) {
    error.value = errorText(e);
  }
  await refresh();
}

async function reveal(item: Presentation) {
  try {
    await revealItemInDir(item.path);
  } catch (e) {
    error.value = errorText(e);
  }
}

export function useRecent() {
  return { items, error, loading, refresh, openFolder, pickFolder, remove, reveal };
}
