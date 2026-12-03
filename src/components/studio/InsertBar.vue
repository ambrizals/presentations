<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { FlowShape } from "../../lib/flowchart";

const { t } = useI18n();
defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ block: [kind: "title" | "text" | "list" | "button"]; media: []; flow: [shape: FlowShape] }>();

// Pilihan bentuk diagram (popover di atas dock).
const flowOpen = ref(false);
const shapes = computed<{ shape: FlowShape; label: string }[]>(() => [
  { shape: "terminal", label: t("studio.insert.flowTerminal") },
  { shape: "process", label: t("studio.insert.flowProcess") },
  { shape: "decision", label: t("studio.insert.flowDecision") },
  { shape: "end", label: t("studio.insert.flowEnd") },
]);
function pickShape(shape: FlowShape) {
  flowOpen.value = false;
  emit("flow", shape);
}
function onFocusOut(e: FocusEvent) {
  const root = e.currentTarget as HTMLElement;
  if (!root.contains(e.relatedTarget as Node | null)) flowOpen.value = false;
}
</script>

<template>
  <!-- Dock melayang di bawah preview: hanya ikon, nama tampil sebagai tooltip (dan aria-label). -->
  <div class="insert" role="toolbar" :aria-label="t('studio.insert.label')">
    <button class="item" :disabled="disabled" :aria-label="t('studio.insert.title')" :data-tip="t('studio.insert.title')" @click="emit('block', 'title')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v16M18 4v16M6 12h12" /></svg>
    </button>
    <button class="item" :disabled="disabled" :aria-label="t('studio.insert.text')" :data-tip="t('studio.insert.text')" @click="emit('block', 'text')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7V5h14v2M12 5v14M9 19h6" /></svg>
    </button>
    <button class="item" :disabled="disabled" :aria-label="t('studio.insert.list')" :data-tip="t('studio.insert.list')" @click="emit('block', 'list')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></svg>
    </button>
    <button class="item wide" :disabled="disabled" :aria-label="t('studio.insert.media')" :data-tip="t('studio.insert.mediaTip')" @click="emit('media')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-9 9" /></svg>
    </button>
    <button class="item" :disabled="disabled" :aria-label="t('studio.insert.button')" :data-tip="t('studio.insert.button')" @click="emit('block', 'button')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="8" rx="4" /><path d="M9 12h6" /></svg>
    </button>
    <div class="flow" @focusout="onFocusOut" @keydown.esc="flowOpen = false">
      <button class="item wide" :disabled="disabled" :aria-label="t('studio.insert.flow')" :aria-expanded="flowOpen" aria-haspopup="menu" :data-tip="t('studio.insert.flowTip')" @click="flowOpen = !flowOpen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="4" rx="2" /><path d="M12 7v3M12 10l-4 3.5 4 3.5 4-3.5zM12 17v2" /><rect x="9" y="19" width="6" height="2" rx="1" /></svg>
      </button>
      <div v-if="flowOpen" class="pop" role="menu">
        <button v-for="s in shapes" :key="s.shape" class="item" role="menuitem" :aria-label="s.label" :data-tip="s.label" @click="pickShape(s.shape)">
          <svg v-if="s.shape === 'terminal'" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="7" width="19" height="10" rx="5" /></svg>
          <svg v-else-if="s.shape === 'process'" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" /></svg>
          <svg v-else-if="s.shape === 'decision'" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 21 12 12 21 3 12z" /></svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4.5" /></svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.insert {
  position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 5;
  display: flex; align-items: flex-end; gap: 6px; padding: 6px 8px; border-radius: 18px;
  background: color-mix(in srgb, var(--card) 78%, transparent);
  -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  box-shadow: 0 10px 30px rgba(0, 0, 0, .28);
  opacity: .85; transition: opacity .15s;
}
.insert:hover, .insert:focus-within { opacity: 1; }
.item {
  position: relative; width: 38px; height: 38px; padding: 0; display: grid; place-items: center;
  border: 1px solid transparent; border-radius: 11px; background: transparent; color: var(--fg);
  transition: transform .14s ease, background .14s ease;
}
.item svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.item:hover:not(:disabled), .item:focus-visible { transform: translateY(-4px) scale(1.14); background: var(--hover); }
.item:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.item:disabled { opacity: .4; cursor: default; }
.item::after {
  content: attr(data-tip); position: absolute; bottom: calc(100% + 10px); left: 50%; transform: translateX(-50%);
  padding: 4px 9px; border-radius: 7px; background: var(--fg); color: var(--bg); font-size: 12px; line-height: 1.35;
  white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .12s ease;
}
.item.wide::after { white-space: normal; width: 230px; text-align: center; }
.item:hover:not(:disabled)::after, .item:focus-visible::after { opacity: 1; }
.flow { position: relative; }
.pop {
  position: absolute; bottom: calc(100% + 14px); left: 50%; transform: translateX(-50%);
  display: flex; gap: 6px; padding: 6px 8px; border-radius: 14px;
  background: var(--card); border: 1px solid var(--border); box-shadow: 0 10px 30px rgba(0, 0, 0, .28);
}
@media (prefers-reduced-motion: reduce) {
  .item, .insert, .item::after { transition: none; }
  .item:hover:not(:disabled), .item:focus-visible { transform: none; }
}
</style>
