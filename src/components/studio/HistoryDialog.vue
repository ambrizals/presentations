<script setup lang="ts">
import { onMounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "vue-i18n";
import { errorText } from "../../lib/errors";
import { useLocale } from "../../i18n/useLocale";

interface Snapshot { name: string; source: string; ts: number }

const { t } = useI18n();
const { locale } = useLocale();
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: []; restored: [html: string] }>();

const list = ref<Snapshot[]>([]);
const error = ref<string | null>(null);
const busy = ref(false);
const sourceLabel = (source: string) => (["ai", "manual", "restore"].includes(source) ? t(`studio.historyDialog.sources.${source}`) : source);

async function restore(s: Snapshot) {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    emit("restored", await invoke<string>("deck_restore", { id: props.id, name: s.name }));
    emit("close");
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  try {
    list.value = await invoke<Snapshot[]>("deck_history", { id: props.id });
  } catch (e) {
    error.value = errorText(e);
  }
});
</script>

<template>
  <div class="modal-bg" @click.self="emit('close')">
    <div class="modal">
      <h2>{{ t("studio.historyDialog.title") }}</h2>
      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="!list.length" class="muted">{{ t("studio.historyDialog.empty") }}</p>
      <ul v-else>
        <li v-for="s in list" :key="s.name">
          <span>
            {{ new Date(s.ts).toLocaleString(locale) }}<br />
            <small>{{ sourceLabel(s.source) }}</small>
          </span>
          <button :disabled="busy" @click="restore(s)">{{ t("studio.historyDialog.restore") }}</button>
        </li>
      </ul>
      <div class="row"><button @click="emit('close')">{{ t("common.close") }}</button></div>
    </div>
  </div>
</template>

<style scoped>
ul { list-style: none; margin: 0; padding: 0 12px 0 0; max-height: 50vh; overflow-y: auto; scrollbar-gutter: stable; display: grid; gap: 6px; }
li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 8px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
small, .muted { color: var(--muted); font-size: 12px; }
.muted { margin: 0; }
</style>
