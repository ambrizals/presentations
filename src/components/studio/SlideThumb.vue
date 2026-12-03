<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { slideUrl } from "../../lib/slideUrl";
import { acquireThumbSlot } from "../../lib/thumbQueue";

const props = defineProps<{ deckId: string; hash: string; version: number }>();

const box = ref<HTMLElement | null>(null);
const scale = ref(0.077);
const visible = ref(false);
const src = ref<string | null>(null);
const n = ref(0);
let alive = true;
let release: (() => void) | null = null;
let timer: number | undefined;
let observer: IntersectionObserver | null = null;
let resizer: ResizeObserver | null = null;

const done = () => {
  clearTimeout(timer);
  release?.();
  release = null;
};

async function load() {
  done();
  const mine = ++n.value;
  const free = await acquireThumbSlot();
  if (!alive || !visible.value || mine !== n.value) return free();
  release = free;
  src.value = slideUrl(props.deckId, "index.html", { mode: "thumb", hash: props.hash, draft: true });
  timer = window.setTimeout(done, 4000); // jangan menahan antrean bila iframe tak kunjung selesai
}

watch(visible, (v) => {
  if (v) void load();
  else {
    n.value++; // batalkan antrean yang tertunda
    src.value = null; // buang iframe yang jauh dari layar
    done();
  }
});
watch(() => [props.version, props.hash], () => visible.value && void load());

onMounted(() => {
  observer = new IntersectionObserver((e) => (visible.value = e.some((x) => x.isIntersecting)), { rootMargin: "300px 0px" });
  if (box.value) {
    observer.observe(box.value);
    // Skala iframe 1920px mengikuti lebar kotak thumbnail.
    resizer = new ResizeObserver(([e]) => (scale.value = e.contentRect.width / 1920));
    resizer.observe(box.value);
  }
});
onBeforeUnmount(() => {
  alive = false;
  observer?.disconnect();
  resizer?.disconnect();
  done();
});
</script>

<template>
  <div ref="box" class="thumb" :style="{ '--s': scale }">
    <iframe v-if="src" :key="n" :src="src" sandbox="allow-scripts" tabindex="-1" aria-hidden="true" @load="done" />
  </div>
</template>

<style scoped>
.thumb { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 4px; background: #111; }
iframe { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; border: 0; transform: scale(var(--s, 0.077)); transform-origin: 0 0; pointer-events: none; }
</style>
