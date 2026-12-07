<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { useSettingsModal, type SettingsTab } from "@/composables/shared/useSettingsModal";
import AiConfigPanel from "./AiConfigPanel.vue";
import AiModesPanel from "./AiModesPanel.vue";
import GeneralPanel from "@/components/molecules/GeneralPanel.vue";

const { t } = useI18n();
const { tab, closeSettings } = useSettingsModal();

// Tab baru tinggal ditambahkan ke daftar ini.
const TABS = computed<{ id: SettingsTab; label: string }[]>(() => [
  { id: "general", label: t("settings.tabs.general") },
  { id: "ai", label: t("settings.tabs.ai") },
  { id: "modes", label: t("settings.tabs.modes") },
]);

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.stopPropagation();
    closeSettings();
  }
}
onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
  <div class="modal-bg" @click.self="closeSettings">
    <div class="settings" role="dialog" aria-modal="true" :aria-label="t('settings.label')">
      <nav class="rail" :aria-label="t('settings.label')">
        <h3>{{ t("settings.title") }}</h3>
        <button v-for="t in TABS" :key="t.id" :class="{ on: tab === t.id }" :aria-current="tab === t.id" @click="tab = t.id">{{ t.label }}</button>
      </nav>
      <section class="content">
        <GeneralPanel v-if="tab === 'general'" />
        <AiConfigPanel v-else-if="tab === 'ai'" @close="closeSettings" />
        <AiModesPanel v-else-if="tab === 'modes'" />
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings { display: grid; grid-template-columns: 190px 1fr; width: min(780px, 94vw); height: min(600px, 88vh); background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: 0 20px 60px rgba(0, 0, 0, .35); }
.rail { display: flex; flex-direction: column; gap: 2px; padding: 14px 0; border-right: 1px solid var(--border); background: var(--bg); }
.rail h3 { margin: 0 16px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.rail button { text-align: left; padding: 9px 16px; border: 0; border-radius: 0; background: transparent; color: var(--fg); font-size: 13px; }
.rail button:hover { background: var(--hover); }
/* Tab aktif: garis aksen di kiri + teks aksen tebal, tanpa isi (selaras bilah aktivitas). */
.rail button.on { background: transparent; border: 0; box-shadow: inset 2px 0 0 var(--accent); color: var(--accent); font-weight: 700; }
.content { overflow-y: auto; padding: 20px 24px 24px; min-width: 0; }
@media (max-width: 640px) {
  .settings { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .rail { flex-direction: row; align-items: center; padding: 8px; border-right: 0; border-bottom: 1px solid var(--border); }
  .rail h3 { display: none; }
}
</style>
