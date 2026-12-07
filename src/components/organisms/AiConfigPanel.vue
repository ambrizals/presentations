<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import ModelCombobox from "@/components/molecules/ModelCombobox.vue";
import { useI18n } from "vue-i18n";
import { useAiConfig } from "@/composables/shared/useAiConfig";
import { errorText } from "@/lib/errors";

interface Preset { id: string; label: string; base_url: string; model: string; key_required: boolean; models: string[] }
interface Settings { provider: string; base_url: string; model: string }

const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const config = useAiConfig();

const presets = ref<Preset[]>([]);
const form = ref<Settings>({ provider: "anthropic", base_url: "", model: "" });
const hasKey = ref(false);
const keyInput = ref("");
const models = ref<string[]>([]);
const modelsSource = ref<"fallback" | "live">("fallback");

const busy = ref("");
const message = ref<{ ok: boolean; text: string } | null>(null);

const preset = computed(() => presets.value.find((p) => p.id === form.value.provider));
const isCustom = computed(() => form.value.provider === "custom");
const insecure = computed(() => {
  try {
    const u = new URL(form.value.base_url);
    return u.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
});

/** Daftar bawaan dulu (instan), lalu ganti dengan daftar asli dari penyedia bila bisa. */
async function fetchModels(silent: boolean) {
  const p = preset.value;
  models.value = [...(p?.models ?? [])];
  modelsSource.value = "fallback";
  if (isCustom.value) return;
  if (silent && p?.key_required && !hasKey.value) return; // tanpa key, daftar asli pasti ditolak
  busy.value = "models";
  try {
    const live = await invoke<string[]>("ai_list_models", { settings: form.value });
    if (live.length) {
      models.value = live;
      modelsSource.value = "live";
    }
    if (!silent) message.value = { ok: true, text: t("settings.ai.modelsCount", { n: live.length }) };
  } catch (e) {
    if (!silent) message.value = { ok: false, text: t("settings.ai.modelsFallbackError", { error: errorText(e) }) };
  } finally {
    busy.value = "";
  }
}

async function refreshKey() {
  hasKey.value = await invoke<boolean>("ai_has_key", { provider: form.value.provider });
}

async function onProvider() {
  const p = preset.value;
  if (p) {
    form.value.base_url = p.base_url;
    form.value.model = p.model;
  }
  keyInput.value = "";
  message.value = null;
  await refreshKey();
  await fetchModels(true);
}

async function saveKeyIfTyped() {
  if (!keyInput.value.trim()) return;
  await invoke("ai_set_key", { provider: form.value.provider, key: keyInput.value });
  keyInput.value = "";
  await refreshKey();
}

async function run(label: string, fn: () => Promise<void>) {
  busy.value = label;
  message.value = null;
  try {
    await fn();
  } catch (e) {
    message.value = { ok: false, text: errorText(e) };
  } finally {
    busy.value = "";
  }
}

const test = () =>
  run("test", async () => {
    await saveKeyIfTyped();
    const r = await invoke<{ base_url: string; model: string }>("ai_test", { settings: form.value });
    message.value = { ok: true, text: t("settings.ai.connected", { url: r.base_url, model: r.model }) };
  });

const loadModels = () =>
  run("models-btn", async () => {
    await saveKeyIfTyped();
    await fetchModels(false);
  });

const clearKey = () =>
  run("clear", async () => {
    await invoke("ai_clear_key", { provider: form.value.provider });
    await refreshKey();
    await fetchModels(true);
  });

const save = () =>
  run("save", async () => {
    await saveKeyIfTyped();
    form.value = await invoke<Settings>("ai_set_settings", { settings: form.value });
    await config.load(); // pemilih di chat dan banner ikut diperbarui
    emit("close");
  });

onMounted(async () => {
  presets.value = await invoke<Preset[]>("ai_presets");
  const s = await invoke<Settings>("ai_get_settings");
  form.value = { provider: s.provider, base_url: s.base_url, model: s.model };
  await refreshKey();
  // Model tersimpan yang tidak ada di daftar tetap tampil (lihat `options`); custom = teks bebas.
  await fetchModels(true);
});
</script>

<template>
  <form class="panel" @submit.prevent="save">
    <h2>{{ t("settings.ai.title") }}</h2>

    <label>{{ t("settings.ai.provider") }}
      <select v-model="form.provider" @change="onProvider">
        <option v-for="p in presets" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
    </label>

    <label>{{ t("settings.ai.baseUrl") }}
      <input v-model="form.base_url" spellcheck="false" :placeholder="t('settings.ai.baseUrlPlaceholder')" />
    </label>
    <p v-if="insecure" class="warn">{{ t("settings.ai.insecure") }}</p>

    <label>{{ t("settings.ai.model") }}
      <input v-if="isCustom" v-model="form.model" spellcheck="false" :placeholder="t('settings.ai.modelCustomPlaceholder')" />
      <ModelCombobox v-else v-model="form.model" :options="models" :placeholder="t('settings.ai.modelPlaceholder')" />
    </label>
    <p v-if="!isCustom" class="muted">
      {{ modelsSource === "live" ? t("settings.ai.modelsLive") : t("settings.ai.modelsFallback") }}
    </p>

    <label>{{ t("settings.ai.apiKey") }}
      <input
        v-model="keyInput"
        type="password"
        autocomplete="off"
        :placeholder="hasKey ? t('settings.ai.keyStored') : preset?.key_required ? t('settings.ai.keyPaste') : t('settings.ai.keyOptional')"
      />
    </label>
    <p class="muted">
      {{ t("settings.ai.keyNote") }}
      <i18n-t v-if="form.provider === 'kilo'" keypath="settings.ai.kiloNote" tag="span">
        <template #model><code>kilo-auto/free</code></template>
      </i18n-t>
    </p>

    <div class="row left">
      <button v-if="!isCustom" type="button" :disabled="!!busy" @click="loadModels">{{ busy.startsWith("models") ? t("settings.ai.loadingModels") : t("settings.ai.reloadModels") }}</button>
      <button type="button" :disabled="!!busy" @click="test">{{ busy === "test" ? t("settings.ai.testing") : t("settings.ai.test") }}</button>
      <button v-if="hasKey" type="button" :disabled="!!busy" @click="clearKey">{{ t("settings.ai.clearKey") }}</button>
    </div>

    <p v-if="message" :class="message.ok ? 'ok' : 'bad'">{{ message.text }}</p>
    <p class="muted">{{ t("settings.ai.privacy") }}</p>

    <div class="row">
      <button type="button" @click="emit('close')">{{ t("common.cancel") }}</button>
      <button class="primary" type="submit" :disabled="!!busy">{{ busy === "save" ? t("common.saving") : t("common.save") }}</button>
    </div>
  </form>
</template>

<style scoped>
.panel { display: grid; gap: 12px; align-content: start; }
h2 { margin: 0 0 2px; font-size: 17px; }
.panel { font-size: 13px; }
.panel :deep(input), .panel :deep(select) { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); font: inherit; width: 100%; }
.panel :deep(input:focus), .panel :deep(select:focus) { outline: none; border-color: var(--accent); }
.row { display: flex; gap: 8px; justify-content: flex-end; }
label { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
.muted { margin: 0; font-size: 12px; color: var(--muted); }
.warn { margin: 0; font-size: 12px; color: #b45309; }
.ok { margin: 0; font-size: 13px; color: #1a7f37; overflow-wrap: anywhere; }
.bad { margin: 0; font-size: 13px; color: #d93025; overflow-wrap: anywhere; }
.row.left { justify-content: flex-start; flex-wrap: wrap; }
</style>
