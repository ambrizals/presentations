<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

export type ActivityId = "chat" | "slides";

defineProps<{ active: ActivityId | null }>();
const emit = defineEmits<{ select: [id: ActivityId] }>();

const { t } = useI18n();
const ITEMS = computed<{ id: ActivityId; label: string }[]>(() => [
  { id: "chat", label: t("studio.activity.chat") },
  { id: "slides", label: t("studio.activity.slides") },
]);
</script>

<template>
  <nav class="activity" :aria-label="t('studio.activity.label')">
    <button
      v-for="it in ITEMS"
      :key="it.id"
      :class="{ on: active === it.id }"
      :title="it.label"
      :aria-label="it.label"
      :aria-pressed="active === it.id"
      @click="emit('select', it.id)"
    >
      <svg v-if="it.id === 'chat'" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.9A8.5 8.5 0 1 1 21 11.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
        <path d="M8.5 10.5h7M8.5 13.5h4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      </svg>
      <svg v-else viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="3" y="4" width="14" height="10.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.7" />
        <path d="M7 18h11a2 2 0 0 0 2-2V8.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      </svg>
    </button>
  </nav>
</template>

<style scoped>
.activity { display: flex; flex-direction: column; align-items: stretch; padding-top: 6px; background: var(--card); border-right: 1px solid var(--border); }
.activity button { height: 46px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 0; background: transparent; color: var(--muted); box-shadow: none; font-weight: 400; }
.activity button:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
/* Aktif: garis aksen di sisi kiri + ikon berwarna aksen (tanpa isi), seperti VS Code. */
.activity button.on { color: var(--accent); background: transparent; border: 0; box-shadow: inset 2px 0 0 var(--accent); }
</style>
