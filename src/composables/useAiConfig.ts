import { computed, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/errors";

export interface Preset {
  id: string;
  label: string;
  base_url: string;
  model: string;
  key_required: boolean;
  models: string[];
}
export interface AiSettings {
  provider: string;
  base_url: string;
  model: string;
}

const MEM = "studio.aiMemory";

function readMemory(): Record<string, { base_url: string; model: string }> {
  try {
    return JSON.parse(localStorage.getItem(MEM) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** Ingat model/base URL terakhir per provider agar berpindah provider tidak menghapusnya. */
function remember(s: AiSettings) {
  try {
    const m = readMemory();
    m[s.provider] = { base_url: s.base_url, model: s.model };
    localStorage.setItem(MEM, JSON.stringify(m));
  } catch {
    /* abaikan */
  }
}

/** Provider + model aktif, daftar model, dan status key; dipakai chat dan dialog pengaturan. */
// State modul-level: modal pengaturan, pemilih di chat, dan banner `needsSetup` selalu sinkron.
const presets = ref<Preset[]>([]);
const settings = ref<AiSettings>({ provider: "", base_url: "", model: "" });
const hasKey = ref(false);
const models = ref<string[]>([]);
const error = ref<string | null>(null);
let token = 0;

const preset = computed(() => presets.value.find((p) => p.id === settings.value.provider));
const needsSetup = computed(() => !!preset.value?.key_required && !hasKey.value);

export function useAiConfig() {

  async function refreshModels() {
    const mine = ++token;
    const p = preset.value;
    models.value = [...(p?.models ?? [])];
    if (!p || p.id === "custom") return;
    if (p.key_required && !hasKey.value) return; // tanpa key daftar asli pasti ditolak
    try {
      const live = await invoke<string[]>("ai_list_models", { settings: settings.value });
      if (mine === token && live.length) models.value = live;
    } catch {
      /* tetap pakai daftar bawaan */
    }
  }

  async function load() {
    try {
      if (!presets.value.length) presets.value = await invoke<Preset[]>("ai_presets");
      const s = await invoke<AiSettings & { has_key: boolean }>("ai_get_settings");
      settings.value = { provider: s.provider, base_url: s.base_url, model: s.model };
      hasKey.value = s.has_key;
      remember(settings.value);
      error.value = null;
    } catch (e) {
      error.value = errorText(e);
      return;
    }
    await refreshModels();
  }

  async function save(next: AiSettings): Promise<boolean> {
    try {
      settings.value = await invoke<AiSettings>("ai_set_settings", { settings: next });
      remember(settings.value);
      error.value = null;
      return true;
    } catch (e) {
      error.value = errorText(e);
      return false;
    }
  }

  /** false bila provider belum bisa dipakai (mis. Kustom tanpa base URL): arahkan ke pengaturan. */
  async function setProvider(id: string): Promise<boolean> {
    const p = presets.value.find((x) => x.id === id);
    if (!p || id === settings.value.provider) return true;
    const mem = readMemory()[id];
    const ok = await save({ provider: id, base_url: mem?.base_url || p.base_url, model: mem?.model || p.model });
    if (!ok) return false;
    hasKey.value = await invoke<boolean>("ai_has_key", { provider: id }).catch(() => false);
    await refreshModels();
    return true;
  }

  async function setModel(model: string) {
    const m = model.trim();
    if (!m || m === settings.value.model) return;
    await save({ ...settings.value, model: m });
  }

  return { presets, settings, hasKey, models, error, preset, needsSetup, load, setProvider, setModel, refreshModels };
}
