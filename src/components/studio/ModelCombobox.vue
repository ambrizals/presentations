<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { floatingStyle } from "../../lib/floating";

const props = defineProps<{ modelValue: string; options: string[]; placeholder?: string; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: string]; commit: [value: string] }>();

const { t } = useI18n();
const MAX_SHOWN = 200;
const open = ref(false);
// Daftar penuh saat baru dibuka; difilter setelah pengguna mengetik.
const typed = ref(false);
const active = ref(-1);
const list = ref<HTMLElement | null>(null);
const root = ref<HTMLElement | null>(null);
const pos = ref<Record<string, string>>({});

function place() {
  if (root.value) pos.value = floatingStyle(root.value, { up: false, minWidth: 0 });
}
const onResize = () => open.value && place();
window.addEventListener("resize", onResize);
onBeforeUnmount(() => window.removeEventListener("resize", onResize));

const matches = computed(() => {
  const q = props.modelValue.trim().toLowerCase();
  return typed.value && q ? props.options.filter((o) => o.toLowerCase().includes(q)) : props.options;
});
const shown = computed(() => matches.value.slice(0, MAX_SHOWN));
const hidden = computed(() => matches.value.length - shown.value.length);

function show() {
  place();
  open.value = true;
  typed.value = false;
  active.value = Math.max(0, shown.value.indexOf(props.modelValue));
  scrollToActive();
}

function onInput(e: Event) {
  emit("update:modelValue", (e.target as HTMLInputElement).value);
  typed.value = true;
  place();
  open.value = true;
  active.value = shown.value.length ? 0 : -1;
}

function pick(value: string) {
  emit("update:modelValue", value);
  emit("commit", value);
  open.value = false;
}

function onBlur() {
  open.value = false;
  emit("commit", props.modelValue);
}

function scrollToActive() {
  nextTick(() => list.value?.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest" }));
}

function onKey(e: KeyboardEvent) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!open.value) return show();
    const n = shown.value.length;
    if (!n) return;
    active.value = (active.value + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    scrollToActive();
  } else if (e.key === "Enter" && open.value && active.value >= 0 && shown.value[active.value]) {
    e.preventDefault(); // jangan kirim form; hanya pilih
    pick(shown.value[active.value]);
  } else if (e.key === "Enter") {
    e.preventDefault();
    open.value = false;
    emit("commit", props.modelValue);
  } else if (e.key === "Escape" && open.value) {
    e.stopPropagation();
    open.value = false;
  }
}

watch(() => props.options, () => (active.value = -1));
</script>

<template>
  <div ref="root" class="combo">
    <input
      :value="modelValue"
      :placeholder="placeholder"
      spellcheck="false"
      autocomplete="off"
      role="combobox"
      :aria-expanded="open"
      @focus="show"
      @input="onInput"
      @keydown="onKey"
      :disabled="disabled"
      @blur="onBlur"
    />
    <Teleport to="body">
      <ul v-if="open && shown.length" ref="list" class="mlist" role="listbox" :style="pos" @mousedown.prevent>
        <li
          v-for="(o, i) in shown"
          :key="o"
          role="option"
          :class="{ active: i === active, current: o === modelValue }"
          :aria-selected="o === modelValue"
          @mouseenter="active = i"
          @click="pick(o)"
        >{{ o }}</li>
        <li v-if="hidden > 0" class="more">{{ t("chat.models.more", { n: hidden }) }}</li>
      </ul>
      <p v-else-if="open && typed && modelValue.trim()" class="mempty" :style="pos">{{ t("chat.models.noMatch") }}</p>
    </Teleport>
  </div>
</template>

<style scoped>
.combo { position: relative; min-width: 0; }
.mlist, .mempty { z-index: 200; margin: 0; background: var(--card); color: var(--fg); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.22); }
.mlist { list-style: none; padding: 4px; overflow: auto; }
.mlist li { padding: 5px 8px; border-radius: 6px; font-size: 13px; cursor: pointer; overflow-wrap: anywhere; }
.mlist li.active { background: var(--hover); }
.mlist li.current { font-weight: 700; color: var(--accent); }
.mlist li.more { color: var(--muted); cursor: default; font-size: 12px; }
.mempty { padding: 8px 10px; font-size: 12px; color: var(--muted); height: fit-content; }
</style>
