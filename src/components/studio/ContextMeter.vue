<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useLocale } from "../../i18n/useLocale";
import { floatingStyle } from "../../lib/floating";

const { t } = useI18n();
const { locale } = useLocale();
const props = defineProps<{
  tokens: number;
  budget: number;
  percent: number;
  summarized: number;
  active: number;
  canCompact: boolean;
  compacting: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ compact: [] }>();

const open = ref(false);
const btn = ref<HTMLButtonElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const pos = ref<Record<string, string>>({});

// Lingkaran kemajuan: aksen normal, kuning mendekati batas, merah saat melewati.
const R = 8;
const C = 2 * Math.PI * R;
const color = computed(() => (props.percent >= 90 ? "#d93025" : props.percent >= 70 ? "#b45309" : "var(--accent)"));
const fmt = (n: number) => n.toLocaleString(locale.value);

function place() {
  if (btn.value) pos.value = floatingStyle(btn.value, { up: false, minWidth: 260 });
}
function onOutside(e: Event) {
  const t = e.target as Node;
  if (btn.value?.contains(t) || pop.value?.contains(t)) return;
  close();
}
function show() {
  place();
  open.value = true;
  document.addEventListener("pointerdown", onOutside, true);
}
function close() {
  if (!open.value) return;
  open.value = false;
  document.removeEventListener("pointerdown", onOutside, true);
}
onBeforeUnmount(() => {
  open.value = true;
  close();
});
</script>

<template>
  <span class="meterwrap">
    <button
      ref="btn"
      type="button"
      class="meter"
      :aria-expanded="open"
      :title="t('chat.context.tip', { percent })"
      :aria-label="t('chat.context.title')"
      @click="open ? close() : show()"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="12" cy="12" :r="R" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3" />
        <circle
          cx="12" cy="12" :r="R" fill="none" :stroke="color" stroke-width="3" stroke-linecap="round"
          :stroke-dasharray="C" :stroke-dashoffset="C * (1 - Math.min(percent, 100) / 100)" transform="rotate(-90 12 12)"
        />
      </svg>
      <span class="pct">{{ percent }}%</span>
    </button>
    <Teleport to="body">
      <div v-if="open" ref="pop" class="pop" :style="pos">
        <h4>{{ t("chat.context.title") }}</h4>
        <p class="big">≈ {{ fmt(tokens) }} <span>{{ t("chat.context.of", { budget: fmt(budget) }) }}</span></p>
        <div class="bar"><i :style="{ width: Math.min(percent, 100) + '%', background: color }" /></div>
        <p v-if="summarized" class="line">{{ t("chat.context.summarized", { n: summarized, active }) }}</p>
        <p v-else class="line">{{ t("chat.context.sent", { n: active }, active) }}</p>
        <p class="hint">{{ t("chat.context.note") }}</p>
        <button class="primary" :disabled="!canCompact || compacting || disabled" @click="emit('compact'); close()">
          {{ compacting ? t("chat.context.compacting") : t("chat.context.compact") }}
        </button>
        <p v-if="!canCompact" class="hint">{{ t("chat.context.nothing") }}</p>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.meterwrap { display: inline-flex; }
.meter { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 11.5px; text-transform: none; letter-spacing: 0; }
.meter:hover, .meter[aria-expanded="true"] { background: var(--hover); color: var(--fg); }
.pop { z-index: 200; display: grid; gap: 8px; padding: 12px; background: var(--card); color: var(--fg); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, .22); }
h4 { margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.big { margin: 0; font-size: 18px; font-weight: 650; }
.big span { font-size: 12px; font-weight: 400; color: var(--muted); }
.bar { height: 6px; border-radius: 3px; background: var(--hover); overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 3px; transition: width .2s; }
.line { margin: 0; font-size: 12.5px; line-height: 1.45; }
.hint { margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--muted); }
</style>
