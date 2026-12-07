<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ChatItem, ChatMode } from "@/composables/studio/ai/useAiChat";
import type { AiMode, ThreadMeta, ThreadSummary } from "@/lib/chatTypes";
import { canChange } from "@/composables/shared/useAiModes";
import ThreadMenu from "@/components/molecules/ThreadMenu.vue";
import ContextMeter from "@/components/molecules/ContextMeter.vue";
import type { Preset } from "@/composables/shared/useAiConfig";
import ModelPicker from "@/components/molecules/ModelPicker.vue";
import { renderMarkdown } from "@/lib/markdown";
import AiReport from "@/components/molecules/AiReport.vue";
import MenuSelect from "@/components/atoms/MenuSelect.vue";
import { useSettingsModal } from "@/composables/shared/useSettingsModal";

const props = defineProps<{
  items: ChatItem[];
  busy: boolean;
  live: string | null;
  needsSetup: boolean;
  presets: Preset[];
  provider: string;
  model: string;
  models: string[];
  /** Mode AI yang bisa dipilih: bawaan lalu custom. */
  modes: AiMode[];
  threads: ThreadMeta[];
  activeThreadId: string;
  summary: ThreadSummary | null;
  compacting: boolean;
  flash: string | null;
  /** Prompt yang baru dibatalkan; dikembalikan ke textbox (menimpa isinya). */
  draft: { text: string; mode: ChatMode; seq: number } | null;
  /** Indeks prompt terakhir yang bisa dikirim ulang (-1 bila tidak ada). */
  resendIndex: number;
  /** Dipanggil sebelum kirim; `false` membatalkan dan teks yang diketik dipertahankan. */
  beforeSend?: () => Promise<boolean>;
  /** "ai": balasan yang mengubah deck tampil sebagai laporan (ringkasan, perubahan, saran). */
  variant?: "design" | "ai";
  /** Tahap balasan yang sedang berjalan, untuk status yang bermakna di tampilan AI. */
  stage?: "waiting" | "writing";
  context: { tokens: number; budget: number; percent: number; summarized: number; active: number; canCompact: boolean };
}>();
const emit = defineEmits<{
  send: [text: string, mode: ChatMode];
  stop: [];
  resend: [];
  undo: [item: ChatItem];
  "apply-pending": [item: ChatItem];
  "discard-pending": [item: ChatItem];
  "goto-slide": [index: number];
  "thread-select": [id: string];
  "thread-create": [];
  "thread-rename": [id: string, title: string];
  "thread-remove": [id: string];
  compact: [];
  "undo-compact": [];
  provider: [id: string];
  model: [name: string];
}>();

const { t, locale } = useI18n();
const { openSettings } = useSettingsModal();
const input = ref("");

let saved: ChatMode = "edit";
try {
  saved = localStorage.getItem("studio.chatMode") || "edit";
} catch {
  /* abaikan */
}
const mode = ref<ChatMode>(saved);
const current = computed(() => props.modes.find((m) => m.id === mode.value));
/** Ringkas izin sebuah mode, mis. "Slide, File aset · Tinjau dulu". */
function permissionSummary(m: AiMode) {
  const p = m.permissions;
  const parts = [p.edit_slides && t("chat.perms.slides"), p.write_assets && t("chat.perms.assets"), p.edit_meta && t("chat.perms.meta")].filter(Boolean);
  if (!parts.length) return t("chat.perms.none");
  return p.review_first ? `${parts.join(", ")} · ${t("chat.perms.review")}` : parts.join(", ");
}
const modeLabel = (m: AiMode) => (m.builtin ? t(`chat.modes.${m.id}`) : m.name);
const modeHint = (m: AiMode) => (m.builtin ? t(`chat.modes.${m.id}Hint`) : m.description || permissionSummary(m));
const modeOptions = computed(() => props.modes.map((m) => ({ value: m.id, label: modeLabel(m), hint: modeHint(m) })));
const modeTip = computed(() => {
  const m = current.value;
  if (!m) return t("chat.mode");
  return m.builtin ? t(`chat.modes.${m.id}Tip`) : `${m.name}: ${m.description || permissionSummary(m)}`;
});
/** Mode tanpa izin mengubah apa pun berperilaku seperti Ask (saran dan placeholder bertema tanya). */
const readOnly = computed(() => (current.value ? !canChange(current.value.permissions) : false));
// Mode yang dihapus di pengaturan: pilihan jatuh ke Edit (Rust juga menolak id yang tak dikenal).
watch(
  () => props.modes,
  (list) => {
    if (list.length && !list.some((m) => m.id === mode.value)) mode.value = "edit";
  },
);
watch(mode, (m) => {
  try {
    localStorage.setItem("studio.chatMode", m);
  } catch {
    /* abaikan */
  }
});
const list = ref<HTMLElement | null>(null);
const area = ref<HTMLTextAreaElement | null>(null);

function grow() {
  const el = area.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 160) + "px";
}
watch(input, () => nextTick(grow));
const isoTime = (ts: number) => new Date(ts).toISOString();
/** Hari ini: jam saja; hari lain: tanggal singkat + jam, dalam bahasa aktif. */
function stamp(ts: number) {
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(locale.value, sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" }).format(d);
}
const fullStamp = (ts: number) => new Intl.DateTimeFormat(locale.value, { dateStyle: "full", timeStyle: "medium" }).format(new Date(ts));

/** Isi textbox (menimpa isinya), pakai mode yang sama, lalu fokus. */
function fill(text: string, m: ChatMode) {
  input.value = text;
  mode.value = m;
  nextTick(() => {
    grow();
    area.value?.focus();
  });
}
watch(
  () => props.draft?.seq,
  () => props.draft && fill(props.draft.text, props.draft.mode),
);
/** Fork: salin prompt lama ke textbox untuk dikirim sebagai varian baru; riwayat tidak berubah. */
const fork = (m: ChatItem) => fill(m.text, m.mode ?? mode.value);
const chips = computed(() =>
  readOnly.value
    ? [t("chat.chips.ask1"), t("chat.chips.ask2"), t("chat.chips.ask3")]
    : [t("chat.chips.edit1"), t("chat.chips.edit2"), t("chat.chips.edit3"), t("chat.chips.edit4")],
);

async function submit() {
  const text = input.value.trim();
  if (!text || props.busy || props.needsSetup) return;
  if (props.beforeSend && !(await props.beforeSend())) return;
  emit("send", text, mode.value);
  input.value = "";
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
}

watch(
  () => [props.items.length, props.live?.length ?? -1, props.compacting],
  async () => {
    await nextTick();
    list.value?.scrollTo({ top: list.value.scrollHeight });
  },
);
</script>

<template>
  <div class="chat">
    <div class="sidehead chathead">
      <ThreadMenu
        :threads="threads"
        :active-id="activeThreadId"
        :disabled="busy || compacting"
        @select="emit('thread-select', $event)"
        @rename="(id, title) => emit('thread-rename', id, title)"
        @remove="emit('thread-remove', $event)"
      />
      <ContextMeter
        v-if="context.tokens > 0"
        v-bind="context"
        :compacting="compacting"
        :disabled="busy"
        @compact="emit('compact')"
      />
      <button class="newchat" :disabled="busy || compacting || (!items.length && !summary)" :title="t('chat.newChat')" :aria-label="t('chat.newChat')" @click="emit('thread-create')">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
      </button>
    </div>
    <p v-if="flash" class="flash" role="status">{{ flash }}</p>

    <div v-if="needsSetup" class="setup">
      <p>{{ t("chat.setup.message") }}</p>
      <button class="primary" @click="openSettings('ai')">{{ t("chat.setup.button") }}</button>
    </div>

    <div ref="list" class="list">
      <div v-if="!items.length && !needsSetup" class="hint">
        <p>{{ t("chat.empty") }}</p>
        <button v-for="c in chips" :key="c" class="chip" @click="input = c">{{ c }}</button>
      </div>

      <template v-for="(m, i) in items" :key="m.id">
        <div v-if="summary && i === summary.upto" class="divider" role="separator">
          <details>
            <summary>{{ t("chat.summary.label", { n: context.summarized }) }}</summary>
            <div class="md sumtext" v-html="renderMarkdown(summary.text)" />
            <button :disabled="busy || compacting" @click="emit('undo-compact')">{{ t("chat.summary.undo") }}</button>
          </details>
        </div>
        <p v-if="m.notice" class="notice">{{ m.notice }}</p>
        <div v-else class="msg" :class="[m.role, { err: m.error, summarized: summary && i < summary.upto }]">
          <AiReport v-if="variant === 'ai' && m.report && !m.error" :report="m.report" :busy="busy" @goto="emit('goto-slide', $event)" @suggest="fill($event, mode)" />
          <div v-else-if="m.text && m.role === 'assistant' && !m.error" class="md" v-html="renderMarkdown(m.text)" />
          <p v-else-if="m.text">{{ m.text }}</p>
          <p v-if="m.error" class="errtext">{{ m.error }}</p>
          <div v-if="m.pending" class="pending">
            <p class="pendhead">{{ t("chat.pending.title") }}</p>
            <ul>
              <li v-if="m.pending.html">{{ t("chat.pending.html") }}</li>
              <li v-if="m.pending.assets.length">{{ t("chat.pending.assets", { files: m.pending.assets.join(", ") }) }}</li>
              <li v-if="m.pending.meta">{{ t("chat.pending.meta") }}</li>
              <li v-for="c in m.report?.changes ?? []" :key="`${c.kind}-${c.index}-${c.title}`">{{ t(`chat.report.${c.kind}`) }}: {{ c.title }}</li>
            </ul>
            <div v-if="m.pending.state === 'waiting'" class="pendacts">
              <button class="primary" :disabled="busy" @click="emit('apply-pending', m)">{{ t("chat.pending.apply") }}</button>
              <button :disabled="busy" @click="emit('discard-pending', m)">{{ t("chat.pending.reject") }}</button>
            </div>
            <span v-else class="muted">{{ t(`chat.pending.${m.pending.state}`) }}</span>
          </div>
          <div class="acts">
            <button v-if="m.applied && m.undoName && !m.undone" :disabled="busy" @click="emit('undo', m)">{{ t("chat.undoReply") }}</button>
            <span v-if="m.undone" class="muted">{{ t("chat.undone") }}</span>
            <button
              v-if="busy && m.role === 'user' && i === items.length - 1"
              type="button" class="ico cancel" :title="t('chat.cancelSendTip')" :aria-label="t('chat.cancelSend')" @click="emit('stop')"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>
            </button>
            <button
              v-if="m.role === 'user'"
              type="button" class="ico" :title="t('chat.forkTip')" :aria-label="t('chat.fork')" @click="fork(m)"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="2" /><circle cx="6" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="2" /><circle cx="18" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="2" /><path d="M18 8v1a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8M12 11v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
            </button>
            <button
              v-if="m.role === 'user' && i === resendIndex && !busy && !needsSetup"
              type="button" class="ico" :title="t('chat.resendTip')" :aria-label="t('chat.resend')" @click="emit('resend')"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
            <button v-if="m.retry && !busy" @click="i === items.length - 1 && resendIndex >= 0 ? emit('resend') : emit('send', m.retry!, m.retryMode ?? mode)">{{ t("common.retry") }}</button>
            <time v-if="m.ts" class="ts" :datetime="isoTime(m.ts)" :title="fullStamp(m.ts)">{{ stamp(m.ts) }}</time>
          </div>
        </div>
      </template>
      <div v-if="summary && summary.upto >= items.length" class="divider" role="separator">
        <details>
          <summary>{{ t("chat.summary.label", { n: context.summarized }) }}</summary>
          <div class="md sumtext" v-html="renderMarkdown(summary.text)" />
          <button :disabled="busy || compacting" @click="emit('undo-compact')">{{ t("chat.summary.undo") }}</button>
        </details>
      </div>

      <div v-if="compacting" class="msg assistant live" aria-live="polite">
        <span class="dots" :aria-label="t('chat.compacting')"><i /><i /><i /></span>
      </div>
      <div v-if="busy" class="msg assistant live" aria-live="polite">
        <div v-if="live" class="md typing" v-html="renderMarkdown(live)" />
        <p v-if="variant === 'ai' && busy && (stage === 'writing' || !live)" class="status" role="status">{{ t(`chat.status.${stage ?? 'waiting'}`) }}</p>
        <span v-else class="dots" :aria-label="t('chat.waiting')"><i /><i /><i /></span>
      </div>
    </div>

    <form class="composer" :class="{ disabled: needsSetup }" @submit.prevent="submit" @click="area?.focus()">
      <textarea
        ref="area"
        v-model="input"
        rows="1"
        :disabled="needsSetup"
        :placeholder="readOnly ? t('chat.placeholder.ask') : t('chat.placeholder.edit')"
        @keydown="onKey"
        @input="grow"
      />
      <div class="tools" @click.stop>
        <div class="pickers">
          <MenuSelect
            class="provider"
            :model-value="provider"
            :options="presets.map((p) => ({ value: p.id, label: p.label }))"
            :disabled="busy"
            :min-width="200"
            :aria-label="t('chat.provider')"
            :title="t('chat.provider')"
            @update:model-value="(v) => emit('provider', v)"
          />
          <ModelPicker
            class="modelbox"
            :model-value="model"
            :options="models"
            :disabled="busy"
            @commit="(m) => emit('model', m)"
          />
        </div>
        <div class="actions">
        <MenuSelect
          v-model="mode"
          :options="modeOptions"
          :min-width="220"
          :aria-label="t('chat.mode')"
          :title="modeTip"
        />
        <button v-if="busy" type="button" class="icon stop" :title="t('chat.stopTip')" :aria-label="t('chat.stop')" @click="emit('stop')">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
        </button>
        <button v-else type="submit" class="icon send" :title="t('chat.sendTip')" :aria-label="t('chat.send')" :disabled="!input.trim() || needsSetup">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l.1 6.5 12 1.9-12 1.9z" fill="currentColor" /></svg>
        </button>
        </div>
      </div>
    </form>
  </div>
</template>

<style scoped>
.chat { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.sidehead button { padding: 2px 8px; font-size: 12px; text-transform: none; letter-spacing: 0; }
.setup { padding: 12px; display: grid; gap: 8px; justify-items: start; background: var(--card); border-bottom: 1px solid var(--border); font-size: 13px; }
.setup p { margin: 0; }
.list { flex: 1; min-height: 0; overflow: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
.hint { color: var(--muted); font-size: 13px; display: grid; gap: 6px; }
.hint p { margin: 0 0 4px; }
.chip { text-align: left; font-size: 12px; padding: 6px 10px; }
.msg { padding: 9px 12px; border-radius: 12px; font-size: 13.5px; line-height: 1.45; max-width: 94%; min-width: 0; border: 1px solid var(--border); }
.msg > p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg.user { align-self: flex-end; background: var(--accent-soft); border-color: var(--accent); }
.msg.assistant { align-self: flex-start; background: var(--card); }
.msg.err { border-color: #d93025; }
.errtext { color: #d93025; }
.acts { display: flex; gap: 6px; margin-top: 6px; }
.acts:empty { display: none; }
.acts .ts { margin-left: auto; align-self: center; font-size: 11px; color: var(--muted); white-space: nowrap; }
.acts button { padding: 2px 8px; font-size: 12px; }
.muted { color: var(--muted); font-size: 12px; }
.status { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.pending { margin-top: 8px; padding: 8px 10px; border: 1px dashed var(--accent); border-radius: 8px; display: grid; gap: 6px; font-size: 12.5px; }
.pending p { margin: 0; }
.pendhead { font-weight: 650; }
.pending ul { margin: 0; padding-left: 1.2em; }
.pendacts { display: flex; gap: 6px; }
.pendacts button { padding: 3px 12px; font-size: 12px; }
.live .dots { display: inline-flex; gap: 4px; align-items: center; height: 1.2em; }
.live .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); opacity: .35; animation: pulse 1.2s infinite ease-in-out; }
.live .dots i:nth-child(2) { animation-delay: .15s; }
.live .dots i:nth-child(3) { animation-delay: .3s; }
@keyframes pulse { 0%, 80%, 100% { opacity: .3; transform: scale(.8); } 40% { opacity: 1; transform: scale(1); } }
.md.typing :deep(> *:last-child)::after { content: ""; display: inline-block; width: 2px; height: 1.05em; margin-left: 2px; vertical-align: text-bottom; background: var(--fg); animation: caret 1s steps(1) infinite; }
@keyframes caret { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .live .dots i, .md.typing :deep(> *:last-child)::after { animation: none; } }
.composer { margin: 8px 10px 10px; padding: 8px 8px 6px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); cursor: text; display: flex; flex-direction: column; gap: 4px; }
.composer:focus-within { border-color: var(--accent); }
.composer.disabled { opacity: .6; cursor: default; }
.composer textarea { width: 100%; resize: none; border: 0; outline: 0; padding: 4px 0; background: transparent; color: var(--fg); font: inherit; font-size: 13.5px; line-height: 1.45; max-height: 160px; min-height: 22px; }
.tools { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; cursor: default; }
.pickers { flex: 1 1 150px; min-width: 0; display: flex; align-items: center; gap: 2px; }
.provider { max-width: 120px; min-width: 0; }
.modelbox { flex: 1; min-width: 70px; }
.actions { margin-left: auto; display: flex; align-items: center; gap: 6px; }
.icon { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border-radius: 8px; }
.icon.stop { background: var(--accent); border: 1.5px solid var(--accent); color: var(--accent-fg, #fff); }
.icon.stop:hover { filter: brightness(1.1); }
.acts .ico { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border-radius: 7px; }
.acts .ico.cancel:hover { color: var(--danger, #e5484d); border-color: var(--danger, #e5484d); }
.icon.send { background: transparent; border: 1.5px solid var(--accent); color: var(--accent); }
.icon.send:hover:not(:disabled) { background: var(--accent-soft); }
.icon.send:disabled { background: transparent; border-color: transparent; color: var(--muted); opacity: .6; }
.md { overflow-wrap: anywhere; }
.md :deep(> *:first-child) { margin-top: 0; }
.md :deep(> *:last-child) { margin-bottom: 0; }
.md :deep(p) { margin: 0 0 .7em; line-height: 1.55; }
.md :deep(ul), .md :deep(ol) { margin: 0 0 .7em; padding-left: 1.3em; }
.md :deep(li) { margin: .2em 0; line-height: 1.5; }
.md :deep(li > p) { margin: 0; }
.md :deep(h1), .md :deep(h2), .md :deep(h3), .md :deep(h4) { margin: 1em 0 .4em; font-size: 1em; font-weight: 650; line-height: 1.3; }
.md :deep(h1) { font-size: 1.12em; }
.md :deep(h2) { font-size: 1.06em; }
.md :deep(strong) { font-weight: 650; }
.md :deep(code) { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; padding: .1em .35em; border-radius: 5px; background: color-mix(in srgb, var(--fg) 10%, transparent); }
.md :deep(pre) { margin: 0 0 .8em; padding: 10px 12px; border-radius: 8px; overflow-x: auto; background: color-mix(in srgb, var(--fg) 8%, var(--bg)); border: 1px solid var(--border); max-width: 100%; }
.md :deep(pre code) { padding: 0; background: none; font-size: 12px; line-height: 1.5; white-space: pre; overflow-wrap: normal; }
.md :deep(blockquote) { margin: 0 0 .7em; padding: .1em 0 .1em .8em; border-left: 3px solid var(--border); color: var(--muted); }
.md :deep(hr) { border: 0; border-top: 1px solid var(--border); margin: .9em 0; }
.md :deep(a) { color: var(--accent); text-decoration: underline dotted; cursor: default; }
.md :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; margin: 0 0 .8em; font-size: .92em; }
.md :deep(th), .md :deep(td) { border: 1px solid var(--border); padding: 4px 8px; text-align: left; }
.chathead { gap: 2px; padding: 0 6px 0 4px; }
.newchat { width: 26px; height: 26px; padding: 0; display: grid; place-items: center; border-radius: 6px; border-color: transparent; background: transparent; color: var(--muted); }
.newchat:hover:not(:disabled) { color: var(--fg); background: var(--hover); }
.flash { margin: 0; padding: 6px 12px; font-size: 12px; color: var(--fg); background: var(--accent-soft); border-bottom: 1px solid var(--border); }
.notice { margin: 0; padding: 0 4px; font-size: 12px; color: var(--muted); font-style: italic; line-height: 1.45; }
.msg.summarized { opacity: .55; }
.divider { margin: 2px 0; }
.divider details { border-top: 1px dashed var(--border); padding-top: 8px; }
.divider summary { cursor: pointer; font-size: 11.5px; text-align: center; color: var(--muted); list-style: none; user-select: none; }
.divider summary::-webkit-details-marker { display: none; }
.divider summary:hover { color: var(--fg); }
.sumtext { margin: 8px 0; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); font-size: 12.5px; }
.divider details > button { font-size: 12px; padding: 2px 9px; }
</style>
