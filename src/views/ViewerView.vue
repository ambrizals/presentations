<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { slideUrl } from "@/lib/slideUrl";
import { confirmAction } from "@/lib/dialog";
import { usePresentationBridge } from "@/composables/shared/usePresentationBridge";

const { t } = useI18n();
const props = defineProps<{ id: string }>();
const router = useRouter();
const frame = ref<HTMLIFrameElement | null>(null);
const showControls = ref(true);
const reloadKey = ref(0);
let hideTimer: number | undefined;

function bump() {
  showControls.value = true;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => (showControls.value = false), 2000);
}

function exit() {
  router.push({ name: "home" });
}

async function resetData() {
  if (!(await confirmAction(t("viewer.resetConfirm"), { title: t("viewer.resetTitle"), okLabel: t("viewer.resetOk") }))) return;
  await invoke("state_reset", { id: props.id });
  reloadKey.value++; // muat ulang iframe dari awal
}

usePresentationBridge(frame, { id: () => props.id, persist: true, onExit: exit });

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") exit();
}

onMounted(async () => {
  window.addEventListener("keydown", onKey);
  window.addEventListener("mousemove", bump);
  bump();
  await getCurrentWindow().setFullscreen(true);
  frame.value?.focus();
});

onBeforeUnmount(async () => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("mousemove", bump);
  clearTimeout(hideTimer);
  await getCurrentWindow().setFullscreen(false);
});
</script>

<template>
  <div class="viewer">
    <iframe
      :key="reloadKey"
      ref="frame"
      :src="slideUrl(props.id)"
      sandbox="allow-scripts"
      allow="fullscreen"
      @load="frame?.focus()"
    />
    <div class="controls" :class="{ hidden: !showControls }">
      <button @click="exit">{{ t("viewer.back") }}</button>
      <button @click="resetData">{{ t("viewer.resetData") }}</button>
    </div>
  </div>
</template>
