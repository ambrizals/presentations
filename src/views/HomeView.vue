<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "vue-i18n";
import { errorText } from "@/lib/errors";
import { useLocale } from "@/i18n/useLocale";
import { useRecent, type OpenedDeck } from "@/composables/shared/useRecent";
import PresentationCard from "@/components/molecules/PresentationCard.vue";

const LAST_PARENT_KEY = "studio.lastParent";

const { t } = useI18n();
const { locale } = useLocale();
const { items, error, loading, refresh, openFolder, pickFolder } = useRecent();
const router = useRouter();
const query = ref("");
const creating = ref(false);
const newTitle = ref("");
const parent = ref<string | null>(localStorage.getItem(LAST_PARENT_KEY));
const createError = ref<string | null>(null);

onMounted(refresh);

async function open() {
  const id = await openFolder();
  if (id) router.push({ name: "studio", params: { id } });
}

async function chooseParent() {
  const picked = await pickFolder(t("home.locationTitle"));
  if (picked) parent.value = picked;
}

async function create() {
  if (!parent.value) return;
  createError.value = null;
  try {
    const { id } = await invoke<OpenedDeck>("deck_create", { parent: parent.value, title: newTitle.value, lang: locale.value });
    localStorage.setItem(LAST_PARENT_KEY, parent.value);
    creating.value = false;
    newTitle.value = "";
    router.push({ name: "studio", params: { id } });
  } catch (e) {
    createError.value = errorText(e);
  }
}
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  return q
    ? items.value.filter((i) => [i.title, i.description, i.author, i.path].some((v) => v?.toLowerCase().includes(q)))
    : items.value;
});
</script>

<template>
  <main class="home">
    <Teleport to="#tb-title"><span data-tauri-drag-region>{{ t("home.title") }}</span></Teleport>
    <Teleport to="#tb-actions">
      <button class="primary" @click="creating = true">{{ t("home.create") }}</button>
      <button @click="open">{{ t("home.open") }}</button>
      <button @click="refresh" :disabled="loading">{{ t("home.refresh") }}</button>
    </Teleport>
    <header v-if="items.length">
      <input v-model="query" type="search" :placeholder="t('home.search')" />
    </header>

    <p v-if="error" class="error">{{ error }}</p>

    <section v-if="!loading && items.length === 0 && !error" class="empty">
      <i18n-t keypath="home.empty" tag="p">
        <template #file><code>index.html</code></template>
      </i18n-t>
      <button class="primary" @click="open">{{ t("home.open") }}</button>
    </section>

    <section v-else class="grid">
      <PresentationCard v-for="item in filtered" :key="item.id" :item="item" />
    </section>
    <div v-if="creating" class="modal-bg" @click.self="creating = false">
      <form class="modal" @submit.prevent="create">
        <h2>{{ t("home.newTitle") }}</h2>
        <input v-model="newTitle" :placeholder="t('home.titlePlaceholder')" autofocus />
        <div class="row location">
          <span :title="parent ?? ''">{{ parent ?? t("home.locationNone") }}</span>
          <button type="button" @click="chooseParent">{{ t("home.chooseLocation") }}</button>
        </div>
        <p v-if="createError" class="error">{{ createError }}</p>
        <div class="row">
          <button type="button" @click="creating = false">{{ t("common.cancel") }}</button>
          <button class="primary" type="submit" :disabled="!newTitle.trim() || !parent">{{ t("home.createSubmit") }}</button>
        </div>
      </form>
    </div>
  </main>
</template>
