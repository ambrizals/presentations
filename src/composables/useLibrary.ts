import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/errors";
import { t } from "../i18n";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

export interface Presentation {
  id: string;
  title: string;
  description?: string;
  author?: string;
  date?: string;
  thumbnail?: string;
}

// State modul-level agar dipakai bersama antar view.
const libraryPath = ref<string | null>(null);
const items = ref<Presentation[]>([]);
const error = ref<string | null>(null);
const loading = ref(false);
let initialized = false;

async function refresh() {
  loading.value = true;
  error.value = null;
  try {
    libraryPath.value = await invoke<string | null>("get_library_path");
    items.value = libraryPath.value ? await invoke<Presentation[]>("list_presentations") : [];
  } catch (e) {
    items.value = [];
    error.value = errorText(e);
  } finally {
    loading.value = false;
  }
}

async function chooseFolder() {
  const picked = await open({ directory: true, multiple: false, title: t("home.pickFolderTitle") });
  if (typeof picked !== "string") return;
  try {
    await invoke("set_library_path", { path: picked });
  } catch (e) {
    error.value = errorText(e);
    return;
  }
  await refresh();
}

async function revealLibrary() {
  if (libraryPath.value) await revealItemInDir(libraryPath.value);
}

export function useLibrary() {
  if (!initialized) {
    initialized = true;
    refresh();
  }
  return { libraryPath, items, error, loading, refresh, chooseFolder, revealLibrary };
}
