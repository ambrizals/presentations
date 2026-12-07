<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { slideUrl } from "@/lib/slideUrl";
import { useI18n } from "vue-i18n";
import { usePresentationBridge } from "@/composables/shared/usePresentationBridge";

export type PreviewMode = "edit" | "view";

const props = withDefaults(defineProps<{ id: string; reloadKey: number; mode: PreviewMode; showModeToggle?: boolean }>(), { showModeToggle: true });
const emit = defineEmits<{
  refresh: [];
  slide: [hash: string];
  edit: [msg: Record<string, unknown>];
  loaded: [];
  "update:mode": [mode: PreviewMode];
}>();

const { t } = useI18n();
const frame = ref<HTMLIFrameElement | null>(null);
const loading = ref(true);
// Posisi slide terakhir, agar reload tidak melempar kembali ke slide pertama.
let hash = "";
usePresentationBridge(frame, {
  id: () => props.id,
  persist: false,
  onSlide: (h) => {
    hash = h;
    emit("slide", h);
  },
  // Hanya iframe mode edit yang boleh mengirim perintah penyuntingan.
  onEdit: (m) => props.mode === "edit" && emit("edit", m),
});

watch(() => [props.reloadKey, props.mode], () => (loading.value = true));

// Hash tidak reaktif agar perubahan slide tidak memicu reload sendiri.
const src = computed(() => {
  void props.reloadKey;
  return slideUrl(props.id, "index.html", { mode: props.mode === "edit" ? "edit" : undefined, hash, draft: true });
});

defineExpose({
  /** Lompat ke slide (id atau nomor) di iframe yang sedang tampil. */
  goto(h: string) {
    hash = h;
    frame.value?.contentWindow?.postMessage({ type: "deck:goto", hash: h }, "*");
  },
  /** Kirim perintah ke iframe (edit:apply, edit:reselect, ...). */
  post(msg: Record<string, unknown>) {
    frame.value?.contentWindow?.postMessage(msg, "*");
  },
  /** Tetapkan slide tujuan untuk pemuatan berikutnya (mis. setelah slide baru ditambahkan). */
  setHash(h: string) {
    hash = h;
  },
});
</script>

<template>
  <div class="preview">
    <div class="bar">
      <div v-if="showModeToggle" class="seg" role="group" :aria-label="t('studio.preview.mode')">
        <button :class="{ on: mode === 'edit' }" :title="t('studio.preview.editTip')" @click="emit('update:mode', 'edit')">{{ t("studio.preview.edit") }}</button>
        <button :class="{ on: mode === 'view' }" :title="t('studio.preview.viewTip')" @click="emit('update:mode', 'view')">{{ t("studio.preview.view") }}</button>
      </div>
      <span class="hint">{{ loading ? t("studio.preview.loading") : "" }}</span>
      <button :title="t('studio.preview.refresh')" :aria-label="t('studio.preview.refresh')" @click="emit('refresh')">↻</button>
    </div>
    <div class="stage">
      <iframe
        :key="`${reloadKey}-${mode}`"
        ref="frame"
        :src="src"
        sandbox="allow-scripts"
        @load="loading = false; emit('loaded')"
      />
      <!-- Dock melayang (InsertBar): menumpuk di atas preview, tidak mengecilkan iframe. -->
      <slot name="tools" />
    </div>
  </div>
</template>

<style scoped>
.preview { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; flex: 1; }
.bar { display: flex; align-items: center; gap: 8px; padding: 5px 10px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--muted); }
.bar button { padding: 2px 9px; font-size: 12px; }
.seg { display: inline-flex; gap: 4px; }
.hint { flex: 1; font-size: 12px; }
.stage { position: relative; flex: 1; min-height: 0; background: #000; }
iframe { width: 100%; height: 100%; border: 0; display: block; }
</style>
