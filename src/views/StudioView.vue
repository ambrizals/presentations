<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "vue-i18n";
import { errorText } from "@/lib/errors";
import { slideTitle } from "@/lib/slideTitle";
import { threadTitle } from "@/lib/threadTitle";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from "vue-router";
import PreviewPane, { type PreviewMode } from "@/components/organisms/PreviewPane.vue";
import SlideRail from "@/components/organisms/SlideRail.vue";
import ActivityBar, { type ActivityId } from "@/components/atoms/ActivityBar.vue";
import InspectorPanel from "@/components/organisms/InspectorPanel.vue";
import InsertBar from "@/components/molecules/InsertBar.vue";
import ViewSwitch from "@/components/molecules/ViewSwitch.vue";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { blocks, MEDIA_EXTENSIONS, mediaKind, mediaSnippet } from "@/lib/mediaSnippets";
import { useDeckEditor } from "@/composables/studio/editor/useDeckEditor";
import { countGotoTo, parseDeck, type SlideInfo, type ThemeVar } from "@/lib/deckSource";
import { slideLayouts } from "@/lib/slideLayouts";
import type { FlowShape } from "@/lib/flowchart";
import { askSaveChanges, confirmAction } from "@/lib/dialog";
import ChatPanel from "@/components/organisms/ChatPanel.vue";
import HistoryDialog from "@/components/organisms/HistoryDialog.vue";
import { useAiChat } from "@/composables/studio/ai/useAiChat";
import { useThreads } from "@/composables/studio/ai/useThreads";
import { useAiConfig } from "@/composables/shared/useAiConfig";
import { useAiModes } from "@/composables/shared/useAiModes";
import { useSettingsModal } from "@/composables/shared/useSettingsModal";
import { useDeck } from "@/composables/studio/deck/useDeck";
import { useAutosave } from "@/composables/studio/deck/useAutosave";
import { useStudioView } from "@/composables/studio/layout/useStudioView";

const CodeEditor = defineAsyncComponent(() => import("@/components/organisms/CodeEditor.vue"));

const props = defineProps<{ id: string }>();
const router = useRouter();
const { t } = useI18n();
// Auto save per presentasi (per perangkat). Mati = perubahan jadi draft di memori sampai disimpan manual.
const autosave = useAutosave(() => props.id);
const deck = useDeck(() => props.id, autosave);
const isMac = navigator.userAgent.includes("Mac");
const saveShortcut = isMac ? "⌘S" : "Ctrl+S";
const threads = useThreads(() => props.id);
const chat = useAiChat(() => props.id, deck, threads);
// Design (editor) or AI (chat + large preview). The chat stays mounted in both, so streams and drafts survive a switch.
const studioView = useStudioView(() => props.id);
const isAi = studioView.isAi;
const modKey = isMac ? "⌘" : "Ctrl+";

async function removeThread(tid: string) {
  const meta = threads.metas.value.find((m) => m.id === tid);
  const yes = await confirmAction(t("chat.threads.removeConfirm", { title: threadTitle(meta?.title ?? "") }), {
    title: t("chat.threads.removeTitle"),
    okLabel: t("common.delete"),
    cancelLabel: t("common.cancel"),
  });
  if (yes) await threads.remove(tid);
}

const showHistory = ref(false);
// Memulihkan versi menimpa index.html di disk, jadi perubahan yang belum disimpan diselesaikan dulu.
async function openHistory() {
  if (await deck.ensureSaved()) showHistory.value = true;
}
const ai = useAiConfig();
const aiModes = useAiModes();
const { openSettings } = useSettingsModal();

async function setProvider(id: string) {
  // Provider yang belum lengkap (mis. Kustom tanpa base URL) dilanjutkan di dialog pengaturan.
  if (!(await ai.setProvider(id))) openSettings("ai");
}

const tab = ref<"design" | "html" | "meta">("design");
const title = computed(() => {
  try {
    return JSON.parse(deck.meta.value).title || props.id;
  } catch {
    return props.id;
  }
});

const statusText = computed(() => {
  if (deck.saveError.value) return deck.saveError.value;
  return t(`studio.status.${deck.status.value}`);
});

// Panel samping (Asisten AI / Slide) dan lebar panel, diingat antar sesi.
const widths = ref({ side: 300, code: 440, chat: 400 });
const activity = ref<ActivityId | null>("chat");
try {
  Object.assign(widths.value, JSON.parse(localStorage.getItem("studio.layout") ?? "{}"));
  const a = localStorage.getItem("studio.activity");
  if (a === "slides" || a === "chat") activity.value = a;
  else if (a === "none") activity.value = null;
} catch {
  /* abaikan */
}
watch(widths, (w) => {
  try {
    localStorage.setItem("studio.layout", JSON.stringify(w));
  } catch {
    /* abaikan */
  }
}, { deep: true });
watch(activity, (a) => {
  try {
    localStorage.setItem("studio.activity", a ?? "none");
  } catch {
    /* abaikan */
  }
});

// Klik ikon yang sedang aktif melipat panel samping (seperti VS Code).
const selectActivity = (id: ActivityId) => (activity.value = activity.value === id ? null : id);

// Selama seret, iframe tidak boleh menelan event pointer (iframe lintas-origin menghentikan pointermove).
const dragging = ref(false);

function drag(which: "side" | "code" | "chat", e: PointerEvent) {
  dragging.value = true;
  const startX = e.clientX;
  const start = widths.value[which];
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - startX;
    const next = which === "code" ? start - dx : start + dx;
    widths.value[which] = Math.min(Math.max(next, which === "code" ? 300 : 240), Math.floor(window.innerWidth * 0.5));
  };
  const up = () => {
    dragging.value = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

// ---------------------------------------------------------------- slide & preview
const preview = ref<InstanceType<typeof PreviewPane> | null>(null);
const slides = ref<SlideInfo[]>([]);
const theme = ref<ThemeVar[]>([]);
const currentSlide = ref(0);
const notice = ref<string | null>(null);
let noticeTimer: number | undefined;

function say(msg: string) {
  notice.value = msg;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (notice.value = null), 6000);
}

let parseTimer: number | undefined;
function reparse() {
  try {
    const d = parseDeck(deck.html.value);
    slides.value = d.slides;
    theme.value = d.theme;
    if (currentSlide.value >= d.slides.length) currentSlide.value = Math.max(0, d.slides.length - 1);
  } catch (e) {
    console.error("parseDeck:", e);
  }
}
watch(
  () => deck.html.value,
  () => {
    clearTimeout(parseTimer);
    parseTimer = window.setTimeout(reparse, 250);
  },
);
watch(() => deck.loaded.value, (l) => l && reparse());

// Thumbnail disegarkan 1 dtk setelah perubahan tersimpan.
const thumbVersion = ref(0);
let thumbTimer: number | undefined;
watch(() => deck.savedKey.value, () => {
  clearTimeout(thumbTimer);
  thumbTimer = window.setTimeout(() => thumbVersion.value++, 1000);
});

const hashFor = (list: SlideInfo[], i: number) => list[i]?.id ?? String(i + 1);

function onSlideHash(h: string) {
  const i = slides.value.findIndex((s) => s.id === h);
  currentSlide.value = i >= 0 ? i : Math.max(0, Number(h) - 1 || 0);
}

const editor = useDeckEditor({ deck, post: (m) => preview.value?.post(m), say, onSave: () => void deck.save() });
const runOp = editor.runOp;

// ---------------------------------------------------------------- sisipkan blok & media
function insertBlock(kind: "title" | "text" | "list" | "button") {
  if (kind !== "button") return editor.insertEl(currentSlide.value, blocks()[kind]);
  const next = slides.value[currentSlide.value + 1];
  const target = next ? (next.id ?? String(currentSlide.value + 2)) : (slides.value[0]?.id ?? "1");
  editor.insertEl(currentSlide.value, blocks().button(target));
}

function insertFlow(shape: FlowShape) {
  const label = { terminal: t("templates.flow.terminal"), process: t("templates.flow.process"), decision: t("templates.flow.decision"), end: t("templates.flow.end") }[shape];
  editor.addFlowNode(currentSlide.value, shape, label);
}

async function importMedia(path: string): Promise<string | null> {
  try {
    return await invoke<string>("deck_import_asset", { id: props.id, path });
  } catch (e) {
    say(errorText(e));
    return null;
  }
}

async function pickMedia(): Promise<string | null> {
  const p = await openDialog({
    multiple: false,
    title: t("studio.media.pickTitle"),
    filters: [{ name: t("studio.media.filter"), extensions: MEDIA_EXTENSIONS }],
  });
  return typeof p === "string" ? importMedia(p) : null;
}

async function insertMedia(path?: string) {
  const rel = path ? await importMedia(path) : await pickMedia();
  const html = rel ? mediaSnippet(rel) : null;
  if (html) editor.insertEl(currentSlide.value, html);
}

async function replaceMedia() {
  const s = editor.selection.value;
  if (!s || !["image", "video", "audio"].includes(s.kind)) return;
  const rel = await pickMedia();
  if (!rel) return;
  if (mediaKind(rel) !== (s.tag === "svg" ? "image" : s.kind)) return say(t("studio.media.mismatch"));
  editor.setAttr("src", rel);
}

/** Setelah operasi slide, arahkan preview ke slide `index` pada deck baru. */
function showSlide(index: number) {
  try {
    const next = parseDeck(deck.html.value).slides;
    const i = Math.min(Math.max(index, 0), next.length - 1);
    currentSlide.value = i;
    preview.value?.setHash(hashFor(next, i));
  } catch {
    /* abaikan */
  }
}

function gotoSlide(i: number) {
  currentSlide.value = i;
  preview.value?.goto(hashFor(slides.value, i));
}
function addSlide(layoutId: string) {
  const layout = slideLayouts().find((l) => l.id === layoutId);
  if (!layout) return;
  const r = runOp({ t: "slide-add", after: currentSlide.value, html: layout.html });
  if (r?.selection) showSlide(r.selection.slide);
}
function duplicateSlide(i: number) {
  const r = runOp({ t: "slide-dup", index: i });
  if (r?.selection) showSlide(r.selection.slide);
}
// Mencegah dialog ganda bila tombol hapus diklik berulang saat dialog masih terbuka.
let confirmingRemove = false;
async function removeSlide(i: number) {
  if (confirmingRemove) return;
  const refs = countGotoTo(deck.html.value, i);
  const warn = refs ? `\n\n${t("studio.removeSlide.gotoWarn", { n: refs }, refs)}` : "";
  const title = slides.value[i]?.title;
  const shown = slides.value[i] ? slideTitle(slides.value[i]) : "";
  confirmingRemove = true;
  const yes = await confirmAction(`${t("studio.removeSlide.confirm", { title: shown })}${warn}`, {
    title: t("studio.removeSlide.title"),
    okLabel: t("common.delete"),
    cancelLabel: t("common.cancel"),
  }).finally(() => (confirmingRemove = false));
  if (!yes) return;
  // Isi deck bisa berubah selama dialog terbuka (AI/edit lain): pastikan indeks masih menunjuk slide yang sama.
  if (slides.value[i]?.title !== title) return say(t("studio.removeSlide.changed"));
  if (runOp({ t: "slide-del", index: i })) showSlide(Math.min(i, slides.value.length - 2));
}
function moveSlide(from: number, to: number) {
  if (runOp({ t: "slide-move", from, to })) showSlide(to);
}

// ---------------------------------------------------------------- mode pratinjau
const mode = ref<PreviewMode>("edit");
// The AI view is for reading the result: the preview is forced to "view" there and the Design choice returns afterwards.
const previewMode = computed<PreviewMode>(() => (isAi.value ? "view" : mode.value));
try {
  if (localStorage.getItem("studio.previewMode") === "view") mode.value = "view";
} catch {
  /* abaikan */
}
watch(mode, (m) => {
  try {
    localStorage.setItem("studio.previewMode", m);
  } catch {
    /* abaikan */
  }
});

async function present() {
  // Viewer membaca dari disk, bukan dari draft.
  if (!(await deck.ensureSaved())) return;
  router.push({ name: "present", params: { id: props.id } });
}

// Pintasan: Cmd/Ctrl+S menyimpan (di mana pun fokusnya, termasuk editor kode); undo/redo untuk edit visual
// (diabaikan saat mengetik di input/editor kode).
function onShortcut(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (deck.loaded.value) void deck.save();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === "1" || e.key === "2")) {
    e.preventDefault();
    studioView.set(e.key === "2" ? "ai" : "design");
    return;
  }
  if ((e.target as HTMLElement | null)?.closest('input,textarea,select,[contenteditable="true"],.cm-editor')) return;
  if (!(e.metaKey || e.ctrlKey) || isAi.value) return;
  const k = e.key.toLowerCase();
  if (k === "z") {
    e.preventDefault();
    if (e.shiftKey) editor.redo();
    else editor.undo();
  } else if (k === "y") {
    e.preventDefault();
    editor.redo();
  }
}

let unlisten: UnlistenFn | undefined;
let unlistenDrop: UnlistenFn | undefined;
let unlistenClose: UnlistenFn | undefined;
/**
 * Boleh meninggalkan Studio? Auto save aktif: selesaikan yang tertunda. Auto save mati dengan perubahan
 * belum tersimpan: tanya Simpan / Buang / Batal (Batal atau gagal menyimpan = tetap di Studio).
 */
async function guardLeave(): Promise<boolean> {
  if (!autosave.value && deck.hasUnsaved()) {
    const choice = await askSaveChanges({
      title: t("studio.unsaved.title"),
      message: t("studio.unsaved.message"),
      save: t("studio.unsaved.save"),
      discard: t("studio.unsaved.discard"),
    });
    if (choice === "cancel") return false;
    if (choice === "save") {
      await deck.save();
      if (deck.status.value === "error") return false;
    }
  } else {
    await deck.flush();
  }
  await threads.flush();
  return true;
}
// Tombol Kembali di title bar, dan pindah deck lewat menu "Terbaru" (komponen yang sama dipakai ulang).
onBeforeRouteLeave(guardLeave);
onBeforeRouteUpdate(guardLeave);

onMounted(async () => {
  window.addEventListener("keydown", onShortcut);
  await deck.load();
  void threads.load();
  void ai.load();
  void aiModes.load();
  unlisten = await listen<{ id: string }>("deck-changed", (e) => {
    if (e.payload.id === props.id) deck.onDiskChanged();
  });
  // Seret berkas media dari Finder/Explorer ke jendela.
  unlistenDrop = await getCurrentWebview().onDragDropEvent(async (ev) => {
    if (ev.payload.type !== "drop" || isAi.value || mode.value !== "edit" || !deck.loaded.value) return;
    for (const path of ev.payload.paths) await insertMedia(path);
  });
  invoke("watch_deck", { id: props.id }).catch((e) => console.error("watch_deck:", e));
  // Menutup jendela: tanpa penjaga ini perubahan yang belum disimpan (atau 700 ms terakhir) hilang.
  try {
    unlistenClose = await getCurrentWindow().onCloseRequested(async (ev) => {
      ev.preventDefault();
      if (await guardLeave()) await getCurrentWindow().destroy();
    });
  } catch (e) {
    console.error("onCloseRequested:", e);
  }
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onShortcut);
  clearTimeout(parseTimer);
  clearTimeout(thumbTimer);
  clearTimeout(noticeTimer);
  unlisten?.();
  unlistenDrop?.();
  try {
    unlistenClose?.();
  } catch {
    /* sudah dilepas */
  }
  invoke("unwatch_deck").catch(() => {});
});
</script>

<template>
  <div class="studio" :class="{ dragging, 'studio--ai': isAi }">
    <Teleport to="#tb-title"><span data-tauri-drag-region>{{ title }}</span></Teleport>
    <Teleport to="#tb-actions">
      <ViewSwitch :model-value="studioView.view.value" :shortcut="modKey" @update:model-value="studioView.set" />
      <span class="tb-status" :class="{ error: deck.status.value === 'error' }">{{ statusText }}</span>
      <label class="tb-switch" :title="t('studio.autosave.tip')">
        <input v-model="autosave" type="checkbox" role="switch" :aria-label="t('studio.autosave.label')" />
        <span class="track" aria-hidden="true" />
        <span>{{ t("studio.autosave.label") }}</span>
      </label>
      <button v-if="!autosave" :disabled="!deck.loaded.value || !deck.dirty.value" :title="t('studio.save.tip', { shortcut: saveShortcut })" @click="deck.save()">{{ t("studio.save.label") }}</button>
      <button :disabled="!deck.loaded.value" @click="openHistory">{{ t("studio.history") }}</button>
      <button class="primary" :disabled="!deck.loaded.value" @click="present">{{ t("studio.present") }}</button>
    </Teleport>

    <div v-if="deck.conflict.value !== null" class="banner">
      {{ t("studio.conflict.message") }}
      <button @click="deck.acceptExternal()">{{ t("studio.conflict.loadDisk") }}</button>
      <button @click="deck.keepMine()">{{ t("studio.conflict.keepMine") }}</button>
    </div>

    <div v-if="notice" class="banner notice" role="status">
      {{ notice }}
      <button @click="notice = null">{{ t("common.close") }}</button>
    </div>

    <p v-if="deck.loadError.value" class="error" style="padding: 16px">{{ deck.loadError.value }}</p>

    <div
      v-else
      class="panes"
      :class="{ 'panes--ai': isAi }"
      :style="{ '--w-side': (isAi ? widths.chat : activity ? widths.side : 0) + 'px', '--w-split': isAi || activity ? '5px' : '0px', '--w-code': widths.code + 'px' }"
    >
      <ActivityBar :active="activity" @select="selectActivity" />
      <section class="pane side" :aria-hidden="!isAi && !activity">
        <div v-show="isAi || activity === 'chat'" class="sidebody">
          <ChatPanel
            :items="chat.items.value"
            :busy="chat.busy.value"
            :live="chat.live.value"
            :needs-setup="ai.needsSetup.value"
            :presets="ai.presets.value"
            :provider="ai.settings.value.provider"
            :model="ai.settings.value.model"
            :models="ai.models.value"
            :before-send="deck.ensureSaved"
            @send="chat.send"
            :draft="chat.draft.value"
            :resend-index="chat.resendIndex.value"
            @resend="chat.resend"
            @stop="chat.cancel"
            @undo="chat.undo"
            :modes="aiModes.modes.value"
            :variant="isAi ? 'ai' : 'design'"
            :stage="chat.stage.value"
            @goto-slide="gotoSlide"
            @apply-pending="chat.applyPending"
            @discard-pending="chat.discardPending"
            :threads="threads.metas.value"
            :active-thread-id="threads.activeId.value"
            :summary="chat.summary.value"
            :compacting="chat.compacting.value"
            :flash="chat.flash.value"
            :context="chat.context.value"
            @thread-select="threads.switchTo"
            @thread-create="threads.create"
            @thread-rename="(tid, title) => threads.rename(tid, title)"
            @thread-remove="removeThread"
            @compact="chat.compact"
            @undo-compact="chat.undoCompact"
            @provider="setProvider"
            @model="ai.setModel"
          />
        </div>
        <div v-show="!isAi && activity === 'slides'" class="sidebody">
          <SlideRail
            v-if="deck.loaded.value"
            :slides="slides"
            :current="currentSlide"
            :deck-id="props.id"
            :version="thumbVersion"
            @select="gotoSlide"
            @add="addSlide"
            @duplicate="duplicateSlide"
            @remove="removeSlide"
            @move="moveSlide"
          />
        </div>
      </section>
      <div class="split" :class="{ off: !isAi && !activity }" @pointerdown.prevent="(isAi || activity) && drag(isAi ? 'chat' : 'side', $event)" />
      <section class="pane">
        <PreviewPane
          ref="preview"
          :mode="previewMode"
          :show-mode-toggle="!isAi"
          :id="props.id"
          @update:mode="mode = $event"
          :reload-key="deck.previewKey.value"
          @refresh="deck.previewKey.value++"
          @slide="onSlideHash"
          @edit="editor.handleMessage"
        >
          <template #tools>
            <InsertBar v-if="previewMode === 'edit'" :disabled="!deck.loaded.value" @block="insertBlock" @media="insertMedia()" @flow="insertFlow" />
          </template>
        </PreviewPane>
      </section>
      <div class="split split--code" @pointerdown.prevent="drag('code', $event)" />
      <section class="pane pane--code">
        <div class="tabs">
          <button :class="{ on: tab === 'design' }" @click="tab = 'design'">{{ t("studio.tabs.design") }}</button>
          <button :class="{ on: tab === 'html' }" @click="tab = 'html'">index.html</button>
          <button :class="{ on: tab === 'meta' }" @click="tab = 'meta'">meta.json</button>
        </div>
        <div v-if="deck.loaded.value" class="code-body">
          <InspectorPanel
            v-show="tab === 'design'"
            :sel="editor.selection.value"
            :flow="editor.flow.value"
            :editing="editor.editing.value"
            :text-scale="editor.textScale.value"
            :theme="theme"
            :slides="slides"
            :can-undo="deck.canUndo.value"
            :can-redo="deck.canRedo.value"
            @style="editor.setStyle"
            @attr="editor.setAttr"
            @theme="editor.setTheme"
            @move="editor.moveEl"
            @duplicate="editor.duplicateEl"
            @remove="editor.removeEl"
            @format="editor.format"
            @replace-media="replaceMedia"
            @geometry="editor.setGeometry"
            @reset-position="editor.resetPosition"
            @reset-size="editor.resetSize"
            @text-scale="editor.setTextScale"
            @layer="editor.setLayer"
            @flow-connect="editor.connectFlow"
            @flow-disconnect="editor.disconnectFlow"
            @undo="editor.undo"
            @redo="editor.redo"
          />
          <CodeEditor v-show="tab === 'html'" language="html" :model-value="deck.html.value" @update:model-value="deck.editHtml" />
          <CodeEditor v-show="tab === 'meta'" language="json" :model-value="deck.meta.value" @update:model-value="deck.editMeta" />
        </div>
      </section>
    </div>

    <HistoryDialog v-if="showHistory" :id="props.id" @close="showHistory = false" @restored="deck.adoptHtml" />
  </div>
</template>
