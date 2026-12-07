<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { SlideInfo } from "@/lib/deckSource";
import { slideTitle } from "@/lib/slideTitle";
import { slideLayouts } from "@/lib/slideLayouts";
import SlideThumb from "@/components/atoms/SlideThumb.vue";

const { t } = useI18n();
const props = defineProps<{ slides: SlideInfo[]; current: number; deckId: string; version: number }>();
const emit = defineEmits<{
  select: [index: number];
  add: [layoutId: string];
  duplicate: [index: number];
  remove: [index: number];
  move: [from: number, to: number];
}>();

const items = ref<HTMLElement[]>([]);
const adding = ref(false);
// Dihitung ulang saat bahasa berganti (t membaca locale reaktif).
const layouts = computed(() => slideLayouts());
const drag = ref<{ from: number; over: number } | null>(null);

const hashOf = (s: SlideInfo) => s.id ?? String(s.index + 1);

function overIndex(y: number): number {
  const els = items.value.filter(Boolean);
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect();
    if (y < r.top + r.height / 2) return i;
  }
  return Math.max(0, els.length - 1);
}

function onDown(e: PointerEvent, i: number) {
  if (e.button !== 0 || (e.target as HTMLElement).closest(".acts")) return;
  const startY = e.clientY;
  let active = false;
  const move = (ev: PointerEvent) => {
    if (!active && Math.abs(ev.clientY - startY) > 6) {
      active = true;
      drag.value = { from: i, over: i };
    }
    if (active && drag.value) drag.value.over = overIndex(ev.clientY);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    const d = drag.value;
    drag.value = null;
    if (active && d) {
      if (d.over !== d.from) emit("move", d.from, d.over);
    } else emit("select", i);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

watch(
  () => props.current,
  async () => {
    await nextTick();
    items.value[props.current]?.scrollIntoView({ block: "nearest" });
  },
);
</script>

<template>
  <aside class="rail" :aria-label="t('studio.slides.list')">
    <div class="sidehead">
      <span>{{ t("studio.slides.title") }} <small>{{ slides.length }}</small></span>
      <button class="add" :class="{ on: adding }" @click="adding = !adding">{{ t("studio.slides.add") }}</button>
    </div>
    <div v-if="adding" class="layouts">
      <button v-for="l in layouts" :key="l.id" @click="emit('add', l.id); adding = false">
        <b>{{ l.label }}</b><small>{{ l.hint }}</small>
      </button>
    </div>

    <div class="list">
      <div
        v-for="s in slides"
        :key="s.index"
        :ref="(el) => (items[s.index] = el as HTMLElement)"
        class="item"
        :class="{
          on: s.index === current,
          dragging: drag?.from === s.index,
          'drop-before': drag && drag.over === s.index && drag.over < drag.from,
          'drop-after': drag && drag.over === s.index && drag.over > drag.from,
        }"
        @pointerdown="onDown($event, s.index)"
      >
        <span class="num">{{ s.index + 1 }}</span>
        <div class="body">
          <SlideThumb :deck-id="deckId" :hash="hashOf(s)" :version="version" />
          <span class="title" :title="slideTitle(s)">{{ slideTitle(s) }}</span>
        </div>
        <div class="acts">
          <button :title="t('studio.slides.duplicate')" :aria-label="t('studio.slides.duplicate')" @click.stop="emit('duplicate', s.index)">
            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2" /></svg>
          </button>
          <button :title="t('studio.slides.remove')" :aria-label="t('studio.slides.remove')" :disabled="slides.length <= 1" @click.stop="emit('remove', s.index)">
            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        </div>
      </div>
      <p v-if="!slides.length" class="empty">{{ t("studio.slides.empty") }}</p>
    </div>
  </aside>
</template>

<style scoped>
.rail { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.sidehead small { margin-left: 4px; color: var(--muted); font-weight: 400; }
.add { padding: 2px 9px; font-size: 12px; text-transform: none; letter-spacing: 0; }
.layouts { display: grid; gap: 4px; padding: 8px 10px; border-bottom: 1px solid var(--border); }
.layouts button { display: grid; text-align: left; padding: 6px 8px; font-size: 12px; }
.layouts small { color: var(--muted); font-size: 11px; }
.list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; }
.item { position: relative; display: flex; gap: 6px; padding: 4px; border: 1.5px solid transparent; border-radius: 8px; cursor: pointer; user-select: none; -webkit-user-select: none; }
.item:hover { background: var(--hover); }
.item.on { border-color: var(--accent); }
.item.on .title, .item.on .num { color: var(--accent); font-weight: 700; }
.item.dragging { opacity: .45; }
.item.drop-before::before, .item.drop-after::after { content: ""; position: absolute; left: 4px; right: 4px; height: 3px; border-radius: 2px; background: var(--accent); }
.item.drop-before::before { top: -6px; }
.item.drop-after::after { bottom: -6px; }
.num { width: 16px; padding-top: 2px; font-size: 11px; color: var(--muted); text-align: right; flex: none; }
.body { display: grid; gap: 4px; min-width: 0; flex: 1; }
.title { font-size: 12px; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.acts { position: absolute; right: 8px; top: 8px; display: none; gap: 3px; }
.item:hover .acts { display: flex; }
.acts button { width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border-radius: 6px; background: var(--card); }
.empty { margin: 0; padding: 8px; font-size: 12px; color: var(--muted); }
</style>
