<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "vue-i18n";
import { errorText } from "../lib/errors";
import { useLocale } from "../i18n/useLocale";
import { useLibrary } from "../composables/useLibrary";
import PresentationCard from "../components/PresentationCard.vue";

const { t } = useI18n();
const { locale } = useLocale();
const { libraryPath, items, error, loading, refresh, chooseFolder, revealLibrary } = useLibrary();
const router = useRouter();
const query = ref("");
const creating = ref(false);
const newTitle = ref("");
const createError = ref<string | null>(null);

async function create() {
  createError.value = null;
  try {
    const id = await invoke<string>("deck_create", { title: newTitle.value, lang: locale.value });
    creating.value = false;
    newTitle.value = "";
    await refresh();
    router.push({ name: "studio", params: { id } });
  } catch (e) {
    createError.value = errorText(e);
  }
}
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  return q
    ? items.value.filter((i) => [i.title, i.description, i.author].some((v) => v?.toLowerCase().includes(q)))
    : items.value;
});
</script>

<template>
  <main class="home">
    <Teleport to="#tb-title"><span data-tauri-drag-region>{{ t("home.title") }}</span></Teleport>
    <Teleport v-if="libraryPath" to="#tb-actions">
      <button class="primary" @click="creating = true">{{ t("home.create") }}</button>
      <button @click="refresh" :disabled="loading">{{ t("home.refresh") }}</button>
      <button @click="revealLibrary">{{ t("home.openFolder") }}</button>
      <button @click="chooseFolder">{{ t("home.changeFolder") }}</button>
    </Teleport>
    <header v-if="libraryPath">
      <input v-model="query" type="search" :placeholder="t('home.search')" />
    </header>

    <p v-if="error" class="error">{{ error }}</p>

    <section v-if="!libraryPath" class="empty">
      <p>{{ t("home.pickFolderHint") }}</p>
      <button class="primary" @click="chooseFolder">{{ t("home.pickFolder") }}</button>
    </section>

    <section v-else-if="!loading && items.length === 0 && !error" class="empty">
      <i18n-t keypath="home.empty" tag="p">
        <template #file><code>index.html</code></template>
      </i18n-t>
      <small>{{ libraryPath }}</small>
    </section>

    <section v-else class="grid">
      <PresentationCard v-for="item in filtered" :key="item.id" :item="item" />
    </section>
    <div v-if="creating" class="modal-bg" @click.self="creating = false">
      <form class="modal" @submit.prevent="create">
        <h2>{{ t("home.newTitle") }}</h2>
        <input v-model="newTitle" :placeholder="t('home.titlePlaceholder')" autofocus />
        <p v-if="createError" class="error">{{ createError }}</p>
        <div class="row">
          <button type="button" @click="creating = false">{{ t("common.cancel") }}</button>
          <button class="primary" type="submit" :disabled="!newTitle.trim()">{{ t("home.createSubmit") }}</button>
        </div>
      </form>
    </div>
  </main>
</template>
