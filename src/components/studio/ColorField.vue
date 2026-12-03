<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { isHex, toHex } from "../../lib/color";

const { t } = useI18n();
const props = defineProps<{ modelValue: string; swatches?: string[]; clearable?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: string]; clear: [] }>();

const BASE = ["#ffffff", "#0f172a", "#ef4444", "#f59e0b", "#22c55e", "#38bdf8", "#8b5cf6", "#ec4899"];
const hex = computed(() => toHex(props.modelValue));
const palette = computed(() => [...new Set([...(props.swatches ?? []).map((c) => toHex(c)).filter(Boolean) as string[], ...BASE])].slice(0, 12));

const text = ref(hex.value ?? "");
watch(hex, (h) => (text.value = h ?? ""));

function commitText() {
  const t = text.value.trim().startsWith("#") ? text.value.trim() : `#${text.value.trim()}`;
  if (isHex(t)) emit("update:modelValue", t.toLowerCase());
  else text.value = hex.value ?? "";
}
</script>

<template>
  <div class="color">
    <div class="row">
      <input type="color" :value="hex ?? '#000000'" :aria-label="t('inspector.color.pick')" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)" />
      <input v-model="text" class="hex" spellcheck="false" :placeholder="t('inspector.color.none')" maxlength="7" @change="commitText" @keydown.enter.prevent="commitText" />
      <button v-if="clearable" type="button" class="clear" :class="{ on: !hex }" :title="t('inspector.color.clear')" @click="emit('clear')">{{ t("inspector.color.clearShort") }}</button>
    </div>
    <div class="sw">
      <button v-for="c in palette" :key="c" type="button" :class="{ on: c === hex }" :style="{ background: c }" :title="c" :aria-label="c" @click="emit('update:modelValue', c)" />
    </div>
  </div>
</template>

<style scoped>
.color { display: grid; gap: 6px; width: 100%; }
.row { display: flex; gap: 6px; align-items: center; }
input[type="color"] { width: 30px; height: 26px; padding: 0; border: 1px solid var(--border); border-radius: 6px; background: transparent; cursor: pointer; }
.hex { width: 78px; padding: 4px 7px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; font-size: 12px; font-family: ui-monospace, Menlo, monospace; }
.clear { padding: 3px 9px; font-size: 12px; }
.sw { display: flex; flex-wrap: wrap; gap: 5px; }
.sw button { width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 1px solid var(--border); }
.sw button.on { border: 2px solid var(--accent); box-shadow: 0 0 0 1px var(--card); }
</style>
