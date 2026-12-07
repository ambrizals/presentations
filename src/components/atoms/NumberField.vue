<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const props = defineProps<{ modelValue: number; min?: number; max?: number; step?: number; unit?: string; decimals?: number }>();
const emit = defineEmits<{ "update:modelValue": [value: number] }>();

const text = ref(fmt(props.modelValue));
function fmt(n: number) {
  return Number.isFinite(n) ? String(Number(n.toFixed(props.decimals ?? 0))) : "";
}
watch(() => props.modelValue, (v) => (text.value = fmt(v)));

const clamp = (n: number) => Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, n));
function commit(n: number) {
  if (!Number.isFinite(n)) {
    text.value = fmt(props.modelValue);
    return;
  }
  const v = clamp(Number(n.toFixed(props.decimals ?? 0)));
  text.value = fmt(v);
  if (v !== props.modelValue) emit("update:modelValue", v);
}
const bump = (dir: 1 | -1) => commit((Number.isFinite(props.modelValue) ? props.modelValue : 0) + dir * (props.step ?? 1));
</script>

<template>
  <div class="num">
    <button type="button" :aria-label="t('inspector.number.decrease')" @click="bump(-1)">−</button>
    <input
      :value="text"
      inputmode="decimal"
      spellcheck="false"
      @input="text = ($event.target as HTMLInputElement).value"
      @change="commit(parseFloat(text))"
      @keydown.enter.prevent="commit(parseFloat(text))"
      @keydown.up.prevent="bump(1)"
      @keydown.down.prevent="bump(-1)"
    />
    <span v-if="unit" class="unit">{{ unit }}</span>
    <button type="button" :aria-label="t('inspector.number.increase')" @click="bump(1)">+</button>
  </div>
</template>

<style scoped>
.num { display: inline-flex; align-items: center; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); overflow: hidden; }
.num button { border: 0; border-radius: 0; padding: 4px 9px; background: transparent; line-height: 1; }
.num input { width: 52px; border: 0; background: transparent; color: var(--fg); font: inherit; font-size: 12.5px; text-align: center; padding: 4px 0; outline: none; }
.unit { font-size: 11px; color: var(--muted); margin-left: -4px; margin-right: 2px; }
</style>
