<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { LIMITS, MAX_CUSTOM_MODES, canChange, useAiModes } from "@/composables/shared/useAiModes";
import { confirmAction } from "@/lib/dialog";
import type { AiMode, Permissions } from "@/lib/chatTypes";

const { t } = useI18n();
const store = useAiModes();

const custom = computed(() => store.modes.value.filter((m) => !m.builtin));
const builtin = computed(() => store.modes.value.filter((m) => m.builtin));
const atLimit = computed(() => custom.value.length >= MAX_CUSTOM_MODES);

/** Draft yang sedang diedit; `null` = tidak ada form terbuka. */
const draft = ref<AiMode | null>(null);
const isNew = ref(false);
const saving = ref(false);

onMounted(() => store.load());

function summary(p: Permissions) {
  const parts = [p.edit_slides && t("chat.perms.slides"), p.write_assets && t("chat.perms.assets"), p.edit_meta && t("chat.perms.meta")].filter(Boolean);
  if (!parts.length) return t("chat.perms.none");
  return p.review_first ? `${parts.join(", ")} · ${t("chat.perms.review")}` : parts.join(", ");
}

function startNew() {
  store.error.value = null;
  isNew.value = true;
  draft.value = {
    id: `m-${Date.now().toString(36)}`, name: "", description: "", instructions: "", builtin: false,
    permissions: { edit_slides: true, write_assets: true, edit_meta: false, review_first: false },
  };
}

function startEdit(m: AiMode) {
  store.error.value = null;
  isNew.value = false;
  draft.value = { ...m, permissions: { ...m.permissions } };
}

function cancel() {
  draft.value = null;
}

/** "Tinjau dulu" hanya bermakna bila mode boleh mengubah sesuatu. */
const reviewable = computed(() => !!draft.value && canChange(draft.value.permissions));

async function save() {
  const d = draft.value;
  if (!d || saving.value) return;
  const next = { ...d, name: d.name.trim(), permissions: { ...d.permissions, review_first: d.permissions.review_first && canChange(d.permissions) } };
  const list = isNew.value ? [...custom.value, next] : custom.value.map((m) => (m.id === next.id ? next : m));
  saving.value = true;
  try {
    if (await store.saveCustom(list)) draft.value = null;
  } finally {
    saving.value = false;
  }
}

async function remove(m: AiMode) {
  const yes = await confirmAction(t("settings.modes.removeConfirm", { name: m.name }), {
    title: t("settings.modes.removeTitle"),
    okLabel: t("common.delete"),
    cancelLabel: t("common.cancel"),
  });
  if (!yes) return;
  await store.saveCustom(custom.value.filter((x) => x.id !== m.id));
  if (draft.value?.id === m.id) draft.value = null;
}

const canSave = computed(() => !!draft.value && draft.value.name.trim().length > 0 && !saving.value);
</script>

<template>
  <section class="panel">
    <h2>{{ t("settings.modes.title") }}</h2>
    <p class="muted">{{ t("settings.modes.intro") }}</p>

    <ul class="modes" :aria-label="t('settings.modes.title')">
      <li v-for="m in builtin" :key="m.id" class="mode">
        <div class="info">
          <strong>{{ t(`chat.modes.${m.id}`) }} <span class="badge">{{ t("settings.modes.builtin") }}</span></strong>
          <span class="muted">{{ t(`chat.modes.${m.id}Hint`) }}</span>
          <span class="perms">{{ summary(m.permissions) }}</span>
        </div>
      </li>
      <li v-for="m in custom" :key="m.id" class="mode">
        <div class="info">
          <strong>{{ m.name }}</strong>
          <span v-if="m.description" class="muted">{{ m.description }}</span>
          <span class="perms">{{ summary(m.permissions) }}</span>
        </div>
        <div class="row">
          <button type="button" @click="startEdit(m)">{{ t("settings.modes.edit") }}</button>
          <button type="button" @click="remove(m)">{{ t("common.delete") }}</button>
        </div>
      </li>
    </ul>

    <div v-if="!draft" class="row left">
      <button type="button" class="primary" :disabled="atLimit" @click="startNew">{{ t("settings.modes.new") }}</button>
      <span v-if="atLimit" class="muted">{{ t("settings.modes.limit", { n: MAX_CUSTOM_MODES }) }}</span>
    </div>

    <form v-else class="form" @submit.prevent="save">
      <h3>{{ isNew ? t("settings.modes.formNew") : t("settings.modes.formEdit") }}</h3>
      <label>
        {{ t("settings.modes.name") }}
        <input v-model="draft.name" type="text" :maxlength="LIMITS.name" :placeholder="t('settings.modes.namePlaceholder')" />
      </label>
      <label>
        {{ t("settings.modes.description") }}
        <input v-model="draft.description" type="text" :maxlength="LIMITS.description" :placeholder="t('settings.modes.descriptionPlaceholder')" />
      </label>

      <fieldset>
        <legend>{{ t("settings.modes.permissions") }}</legend>
        <label class="check">
          <input v-model="draft.permissions.edit_slides" type="checkbox" />
          <span><b>{{ t("settings.modes.perm.slides") }}</b><small>{{ t("settings.modes.perm.slidesHint") }}</small></span>
        </label>
        <label class="check">
          <input v-model="draft.permissions.write_assets" type="checkbox" />
          <span><b>{{ t("settings.modes.perm.assets") }}</b><small>{{ t("settings.modes.perm.assetsHint") }}</small></span>
        </label>
        <label class="check">
          <input v-model="draft.permissions.edit_meta" type="checkbox" />
          <span><b>{{ t("settings.modes.perm.meta") }}</b><small>{{ t("settings.modes.perm.metaHint") }}</small></span>
        </label>
        <label class="check" :class="{ off: !reviewable }">
          <input v-model="draft.permissions.review_first" type="checkbox" :disabled="!reviewable" />
          <span><b>{{ t("settings.modes.perm.review") }}</b><small>{{ t("settings.modes.perm.reviewHint") }}</small></span>
        </label>
      </fieldset>

      <label>
        {{ t("settings.modes.instructions") }}
        <textarea v-model="draft.instructions" rows="5" :maxlength="LIMITS.instructions" :placeholder="t('settings.modes.instructionsPlaceholder')" />
        <small class="muted">{{ t("settings.modes.instructionsHint") }} · {{ t("settings.modes.counter", { n: draft.instructions.length, max: LIMITS.instructions }) }}</small>
      </label>

      <div class="row">
        <button type="button" @click="cancel">{{ t("common.cancel") }}</button>
        <button type="submit" class="primary" :disabled="!canSave">{{ saving ? t("common.saving") : t("common.save") }}</button>
      </div>
    </form>

    <p v-if="store.error.value" class="bad" role="alert">{{ store.error.value }}</p>
  </section>
</template>

<style scoped>
.panel { display: grid; gap: 12px; align-content: start; font-size: 13px; }
h2 { margin: 0 0 2px; font-size: 17px; }
h3 { margin: 0; font-size: 14px; }
.panel :deep(input[type="text"]), .panel :deep(textarea) { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); font: inherit; width: 100%; box-sizing: border-box; }
.panel :deep(textarea) { resize: vertical; }
.panel :deep(input:focus), .panel :deep(textarea:focus) { outline: none; border-color: var(--accent); }
label { display: grid; gap: 4px; color: var(--muted); }
.muted { margin: 0; font-size: 12px; color: var(--muted); }
.bad { margin: 0; font-size: 13px; color: #d93025; overflow-wrap: anywhere; }
.modes { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.mode { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.info { display: grid; gap: 2px; min-width: 0; }
.info strong { color: var(--fg); }
.perms { font-size: 12px; color: var(--accent); }
.badge { margin-left: 6px; padding: 1px 7px; font-size: 10.5px; font-weight: 600; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
.row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.row.left { justify-content: flex-start; flex-wrap: wrap; }
.row button { padding: 5px 12px; font-size: 12.5px; }
.form { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--accent); border-radius: 10px; }
fieldset { margin: 0; padding: 10px 12px; display: grid; gap: 8px; border: 1px solid var(--border); border-radius: 8px; }
legend { padding: 0 6px; font-size: 12px; color: var(--muted); }
.check { display: flex; align-items: flex-start; gap: 10px; color: var(--fg); }
.check input { margin-top: 3px; }
.check span { display: grid; gap: 1px; }
.check small { color: var(--muted); font-size: 12px; }
.check.off { opacity: .55; }
</style>
