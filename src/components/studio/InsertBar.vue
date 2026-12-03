<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t } = useI18n();
defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ block: [kind: "title" | "text" | "list" | "button"]; media: [] }>();
</script>

<template>
  <div class="insert" role="toolbar" :aria-label="t('studio.insert.label')">
    <span class="lbl">{{ t("studio.insert.label") }}</span>
    <button :disabled="disabled" @click="emit('block', 'title')">{{ t("studio.insert.title") }}</button>
    <button :disabled="disabled" @click="emit('block', 'text')">{{ t("studio.insert.text") }}</button>
    <button :disabled="disabled" @click="emit('block', 'list')">{{ t("studio.insert.list") }}</button>
    <button :disabled="disabled" :title="t('studio.insert.mediaTip')" @click="emit('media')">{{ t("studio.insert.media") }}</button>
    <button :disabled="disabled" @click="emit('block', 'button')">{{ t("studio.insert.button") }}</button>
  </div>
</template>

<style scoped>
.insert { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; padding: 5px 10px; border-bottom: 1px solid var(--border); background: var(--card); }
.lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin-right: 3px; }
button { padding: 2px 9px; font-size: 12px; }
</style>
