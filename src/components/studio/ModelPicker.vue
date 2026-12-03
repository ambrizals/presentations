<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { floatingStyle } from "../../lib/floating";

const { t } = useI18n();
const props = defineProps<{ modelValue: string; options: string[]; disabled?: boolean }>();
const emit = defineEmits<{ commit: [value: string] }>();

const MAX_SHOWN = 200;
const open = ref(false);
const query = ref("");
const active = ref(0);
const btn = ref<HTMLButtonElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const search = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const pos = ref<Record<string, string>>({});

const q = computed(() => query.value.trim());
const matches = computed(() => {
  const needle = q.value.toLowerCase();
  return needle ? props.options.filter((o) => o.toLowerCase().includes(needle)) : props.options;
});
const shown = computed(() => matches.value.slice(0, MAX_SHOWN));
const hidden = computed(() => matches.value.length - shown.value.length);
// Teks yang tidak ada di daftar bisa dipakai apa adanya sebagai nama model.
const custom = computed(() => (q.value && !props.options.includes(q.value) ? q.value : null));
const rows = computed(() => [...shown.value, ...(custom.value ? [custom.value] : [])]);

function place() {
  if (btn.value) pos.value = floatingStyle(btn.value, { up: true, minWidth: 300 });
}
function onOutside(e: Event) {
  const t = e.target as Node;
  if (btn.value?.contains(t) || pop.value?.contains(t)) return;
  close();
}
const onResize = () => open.value && place();

function scrollActive() {
  nextTick(() => list.value?.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest" }));
}

function show() {
  if (props.disabled) return;
  query.value = "";
  place();
  active.value = Math.max(0, props.options.indexOf(props.modelValue));
  open.value = true;
  document.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("resize", onResize);
  nextTick(() => {
    search.value?.focus();
    scrollActive();
  });
}
function close() {
  if (!open.value) return;
  open.value = false;
  document.removeEventListener("pointerdown", onOutside, true);
  window.removeEventListener("resize", onResize);
  btn.value?.focus();
}
function pick(v: string) {
  emit("commit", v);
  close();
}

function onInput() {
  active.value = 0;
  nextTick(() => (list.value && (list.value.scrollTop = 0)));
}
function onKey(e: KeyboardEvent) {
  const n = rows.value.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!n) return;
    active.value = (active.value + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    scrollActive();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const v = rows.value[active.value] ?? custom.value;
    if (v) pick(v);
  } else if (e.key === "Escape") {
    e.stopPropagation();
    close();
  }
}
function onBtnKey(e: KeyboardEvent) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    show();
  }
}

onBeforeUnmount(() => {
  open.value = true; // pastikan listener dilepas
  close();
});
</script>

<template>
  <span class="pickwrap">
    <button
      ref="btn"
      type="button"
      class="trigger"
      :disabled="disabled"
      :title="t('chat.models.title')"
      :aria-label="t('chat.models.title')"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="open ? close() : show()"
      @keydown="onBtnKey"
    >
      <span class="lbl">{{ modelValue || t("chat.models.pick") }}</span>
      <svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
    </button>
    <Teleport to="body">
      <div v-if="open" ref="pop" class="pop" :style="pos">
        <div class="searchbox">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2" /><path d="M16 16l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          <input
            ref="search"
            v-model="query"
            :placeholder="t('chat.models.search', { n: options.length })"
            spellcheck="false"
            autocomplete="off"
            @input="onInput"
            @keydown="onKey"
          />
        </div>
        <ul ref="list" class="items" role="listbox" @mousedown.prevent>
          <li
            v-for="(o, i) in rows"
            :key="o + (i >= shown.length ? '#custom' : '')"
            role="option"
            :aria-selected="o === modelValue"
            :class="{ active: i === active, current: o === modelValue, extra: i >= shown.length }"
            @mouseenter="active = i"
            @click="pick(o)"
          >
            <template v-if="i >= shown.length">{{ t("chat.models.use", { name: o }) }}</template>
            <template v-else>{{ o }}</template>
          </li>
          <li v-if="hidden > 0" class="more">{{ t("chat.models.more", { n: hidden }) }}</li>
          <li v-if="!rows.length" class="more">{{ t("chat.models.none") }}</li>
        </ul>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.pickwrap { display: inline-flex; min-width: 0; }
.trigger { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0; padding: 3px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; }
.trigger:hover:not(:disabled), .trigger[aria-expanded="true"] { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
.lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.trigger svg { flex: none; }
.pop { z-index: 200; display: flex; flex-direction: column; background: var(--card); color: var(--fg); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.22); overflow: hidden; }
.searchbox { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--border); color: var(--muted); }
.searchbox input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--fg); font: inherit; font-size: 13px; }
.items { list-style: none; margin: 0; padding: 4px; overflow: auto; flex: 1; min-height: 0; }
.items li { padding: 6px 8px; border-radius: 6px; font-size: 13px; cursor: pointer; overflow-wrap: anywhere; }
.items li.active { background: var(--hover); }
.items li.current { font-weight: 700; color: var(--accent); }
.items li.extra { font-style: italic; }
.items li.more { color: var(--muted); cursor: default; font-size: 12px; }
</style>
