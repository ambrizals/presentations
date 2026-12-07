<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import SettingsModal from "@/components/organisms/SettingsModal.vue";
import RecentMenu from "@/components/molecules/RecentMenu.vue";
import { useSettingsModal } from "@/composables/shared/useSettingsModal";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const settings = useSettingsModal();
// Viewer fullscreen tanpa title bar.
const showBar = computed(() => route.name !== "present");
const canBack = computed(() => route.name === "studio");
const isMac = navigator.userAgent.includes("Mac");

// Cmd/Ctrl+, membuka pengaturan (kebiasaan macOS/VS Code).
function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === "," && showBar.value) {
    e.preventDefault();
    settings.open.value ? settings.closeSettings() : settings.openSettings();
  }
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <div class="app">
    <!-- Target Teleport untuk judul/aksi tiap halaman; selalu ada di DOM (v-show). -->
    <div v-show="showBar" class="titlebar" :class="{ mac: isMac }" data-tauri-drag-region>
      <button v-if="canBack" class="tb-back" :title="t('common.backToList')" @click="router.push({ name: 'home' })">{{ t("common.list") }}</button>
      <RecentMenu v-if="canBack" />
      <div id="tb-title" class="tb-title" data-tauri-drag-region></div>
      <div id="tb-actions" class="tb-actions"></div>
      <span class="tb-sep" aria-hidden="true" />
      <button class="tb-icon" :title="t('settings.openTooltip')" :aria-label="t('settings.title')" :class="{ on: settings.open.value }" @click="settings.openSettings()">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
    <div class="content">
      <!-- key = id deck: pindah deck membuat Studio dimuat ulang bersih (state, watcher, thread). -->
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="String(route.params.id ?? route.name)" />
      </RouterView>
    </div>
    <SettingsModal v-if="settings.open.value" />
  </div>
</template>
