<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ThreadMeta } from "../../lib/chatTypes";
import { threadTitle } from "../../lib/threadTitle";
import { floatingStyle } from "../../lib/floating";
import { timeAgo as ago } from "../../lib/time";

const { t, locale: msgLocale } = useI18n();
const props = defineProps<{ threads: ThreadMeta[]; activeId: string; disabled?: boolean }>();
const emit = defineEmits<{ select: [id: string]; rename: [id: string, title: string]; remove: [id: string] }>();

const open = ref(false);
const btn = ref<HTMLButtonElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const pos = ref<Record<string, string>>({});
const editing = ref<string | null>(null);
const draft = ref("");

// Dibaca agar teks relatif ikut diperbarui saat bahasa berganti.
const timeAgo = (ts: number) => (msgLocale.value, ago(ts));

const active = computed(() => props.threads.find((t) => t.id === props.activeId));

function place() {
  if (btn.value) pos.value = floatingStyle(btn.value, { up: false, minWidth: 300 });
}
function onOutside(e: Event) {
  const t = e.target as Node;
  if (btn.value?.contains(t) || pop.value?.contains(t)) return;
  close();
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && !editing.value) {
    e.stopPropagation();
    close();
  }
}
function show() {
  if (props.disabled) return;
  place();
  open.value = true;
  document.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("keydown", onKey, true);
}
function close() {
  if (!open.value) return;
  open.value = false;
  editing.value = null;
  document.removeEventListener("pointerdown", onOutside, true);
  window.removeEventListener("keydown", onKey, true);
}
function pick(id: string) {
  if (editing.value) return;
  emit("select", id);
  close();
}
function startRename(th: ThreadMeta) {
  editing.value = th.id;
  draft.value = threadTitle(th.title);
  nextTick(() => (pop.value?.querySelector("input.rename") as HTMLInputElement | null)?.select());
}
function commitRename() {
  const id = editing.value;
  editing.value = null;
  if (id && draft.value.trim()) emit("rename", id, draft.value);
}
function askRemove(th: ThreadMeta) {
  close();
  emit("remove", th.id);
}

onBeforeUnmount(() => {
  open.value = true;
  close();
});
</script>

<template>
  <span class="threadwrap">
    <button
      ref="btn"
      type="button"
      class="trigger"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :title="t('chat.threads.choose')"
      @click="open ? close() : show()"
    >
      <span class="lbl">{{ active ? threadTitle(active.title) : t("chat.threads.untitled") }}</span>
      <svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
    </button>
    <Teleport to="body">
      <div v-if="open" ref="pop" class="pop" role="listbox" :style="pos">
        <ul>
          <li
            v-for="th in threads"
            :key="th.id"
            role="option"
            :aria-selected="th.id === activeId"
            :class="{ current: th.id === activeId }"
            @click="pick(th.id)"
          >
            <template v-if="editing === th.id">
              <input
                v-model="draft"
                class="rename"
                maxlength="80"
                spellcheck="false"
                @click.stop
                @keydown.enter.prevent="commitRename"
                @keydown.esc.prevent.stop="editing = null"
                @blur="commitRename"
              />
            </template>
            <template v-else>
              <span class="main">
                <b>{{ threadTitle(th.title) }}</b>
                <small>{{ timeAgo(th.updatedAt) }} · {{ t("chat.threads.count", { n: th.count }, th.count) }}</small>
              </span>
              <span class="acts">
                <button :title="t('chat.threads.rename')" :aria-label="t('chat.threads.rename')" @click.stop="startRename(th)">
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
                </button>
                <button :title="t('chat.threads.remove')" :aria-label="t('chat.threads.remove')" @click.stop="askRemove(th)">
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
                </button>
              </span>
            </template>
          </li>
        </ul>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.threadwrap { display: inline-flex; min-width: 0; flex: 1; }
.trigger { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; padding: 3px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--fg); font: inherit; font-size: 12.5px; font-weight: 600; text-transform: none; letter-spacing: 0; cursor: pointer; }
.trigger:hover:not(:disabled), .trigger[aria-expanded="true"] { background: var(--hover); }
.lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.trigger svg { flex: none; color: var(--muted); }
.pop { z-index: 200; background: var(--card); color: var(--fg); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, .22); overflow: auto; }
ul { list-style: none; margin: 0; padding: 4px; }
li { position: relative; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 6px; cursor: pointer; }
li:hover { background: var(--hover); }
li.current .main b { color: var(--accent); }
.main { display: grid; min-width: 0; flex: 1; }
.main b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.main small { color: var(--muted); font-size: 11.5px; }
.acts { display: none; gap: 3px; }
li:hover .acts { display: flex; }
.acts button { width: 24px; height: 24px; padding: 0; display: grid; place-items: center; border-radius: 6px; background: var(--card); }
.rename { flex: 1; min-width: 0; padding: 4px 7px; border: 1.5px solid var(--accent); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; font-size: 13px; outline: none; }
</style>
