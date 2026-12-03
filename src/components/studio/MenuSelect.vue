<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { floatingStyle } from "../../lib/floating";

interface Option { value: string; label: string; hint?: string }

const props = defineProps<{
  modelValue: string;
  options: Option[];
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  up?: boolean;
  minWidth?: number;
  /** Tampil sebagai kolom berborder (untuk panel pengaturan) alih-alih tombol ghost. */
  field?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const open = ref(false);
const active = ref(0);
const btn = ref<HTMLButtonElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const pos = ref<Record<string, string>>({});
const current = computed(() => props.options.find((o) => o.value === props.modelValue));

function place() {
  if (btn.value) pos.value = floatingStyle(btn.value, { up: props.up ?? true, minWidth: props.minWidth ?? 160 });
}

function onOutside(e: Event) {
  const t = e.target as Node;
  if (btn.value?.contains(t) || pop.value?.contains(t)) return;
  close();
}
function onAny() {
  if (open.value) place();
}

function show() {
  if (props.disabled) return;
  place();
  active.value = Math.max(0, props.options.findIndex((o) => o.value === props.modelValue));
  open.value = true;
  document.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("resize", onAny);
  nextTick(() => pop.value?.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest" }));
}

function close() {
  open.value = false;
  document.removeEventListener("pointerdown", onOutside, true);
  window.removeEventListener("resize", onAny);
}

function pick(v: string) {
  emit("update:modelValue", v);
  close();
}

function onKey(e: KeyboardEvent) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!open.value) return show();
    const n = props.options.length;
    active.value = (active.value + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    nextTick(() => pop.value?.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest" }));
  } else if (e.key === "Enter" && open.value) {
    e.preventDefault();
    pick(props.options[active.value].value);
  } else if (e.key === "Escape" && open.value) {
    e.stopPropagation();
    close();
  }
}

onBeforeUnmount(close);
</script>

<template>
  <span class="menuwrap">
  <button
    ref="btn"
    type="button"
    class="sel"
    :class="{ field }"
    :disabled="disabled"
    :title="title"
    :aria-label="ariaLabel"
    aria-haspopup="listbox"
    :aria-expanded="open"
    @click="open ? close() : show()"
    @keydown="onKey"
  >
    <span class="lbl">{{ current?.label ?? modelValue }}</span>
    <svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
  </button>
  <Teleport to="body">
    <ul v-if="open" ref="pop" class="menu" role="listbox" :style="pos" @mousedown.prevent>
      <li
        v-for="(o, i) in options"
        :key="o.value"
        role="option"
        :aria-selected="o.value === modelValue"
        :class="{ active: i === active, current: o.value === modelValue }"
        @mouseenter="active = i"
        @click="pick(o.value)"
      >
        <span>{{ o.label }}</span>
        <small v-if="o.hint">{{ o.hint }}</small>
      </li>
    </ul>
  </Teleport>
  </span>
</template>

<style scoped>
.menuwrap { display: inline-flex; min-width: 0; max-width: 100%; }
.menuwrap:has(.field) { display: flex; width: 100%; }
.sel { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0; padding: 3px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; }
.sel:hover:not(:disabled), .sel[aria-expanded="true"] { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
.sel.field { width: 100%; justify-content: space-between; padding: 5px 9px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); font-size: 12.5px; }
.sel.field:hover:not(:disabled) { background: var(--hover); }
.sel .lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sel svg { flex: none; }
.menu { z-index: 200; margin: 0; padding: 4px; list-style: none; overflow: auto; background: var(--card); color: var(--fg); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.22); }
.menu li { display: grid; padding: 6px 8px; border-radius: 6px; font-size: 13px; cursor: pointer; overflow-wrap: anywhere; }
.menu li small { color: var(--muted); font-size: 11.5px; }
.menu li.active { background: var(--hover); }
.menu li.current span { font-weight: 700; color: var(--accent); }
</style>
