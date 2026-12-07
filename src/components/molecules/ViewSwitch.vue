<script setup lang="ts">
import { useI18n } from "vue-i18n";

defineProps<{ modelValue: "design" | "ai"; shortcut: string }>();
const emit = defineEmits<{ "update:modelValue": [view: "design" | "ai"] }>();
const { t } = useI18n();
</script>

<template>
  <div class="view-switch" role="group" :aria-label="t('studio.view.label')">
    <button :class="{ on: modelValue === 'design' }" :aria-pressed="modelValue === 'design'" :title="t('studio.view.designTip', { shortcut: `${shortcut}1` })" @click="emit('update:modelValue', 'design')">{{ t("studio.view.design") }}</button>
    <button :class="{ on: modelValue === 'ai' }" :aria-pressed="modelValue === 'ai'" :title="t('studio.view.aiTip', { shortcut: `${shortcut}2` })" @click="emit('update:modelValue', 'ai')">{{ t("studio.view.ai") }}</button>
  </div>
</template>

<style scoped>
.view-switch { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: 8px; }
.view-switch button { border-color: transparent; background: transparent; color: var(--muted); }
.view-switch button.on { background: var(--accent); color: #fff; }
</style>
