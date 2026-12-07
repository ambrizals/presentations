<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useRecent } from "@/composables/shared/useRecent";

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const { items, error, refresh, openFolder } = useRecent();
const open = ref(false);
const root = ref<HTMLElement | null>(null);

async function toggle() {
  open.value = !open.value;
  if (open.value) await refresh();
}

// Pindah deck tanpa menutup apa pun: StudioView menyimpan dulu sebelum route berganti.
function go(id: string) {
  open.value = false;
  if (route.params.id !== id) router.push({ name: "studio", params: { id } });
}

async function openOther() {
  open.value = false;
  const id = await openFolder();
  if (id) router.push({ name: "studio", params: { id } });
}

function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener("mousedown", onDocClick));
onBeforeUnmount(() => document.removeEventListener("mousedown", onDocClick));
</script>

<template>
  <div ref="root" class="recent-menu">
    <button class="tb-recent" :class="{ on: open }" :aria-expanded="open" @click="toggle">{{ t("home.recent") }} ▾</button>
    <div v-if="open" class="recent-pop" role="menu">
      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="items.length === 0" class="muted">{{ t("home.recentEmpty") }}</p>
      <button
        v-for="item in items.slice(0, 10)"
        :key="item.id"
        role="menuitem"
        :class="{ current: item.id === route.params.id }"
        :disabled="item.missing"
        :title="item.missing ? t('home.missing') : item.path"
        @click="go(item.id)"
      >
        <span>{{ item.title }}</span>
        <small v-if="item.missing">{{ t("home.missing") }}</small>
      </button>
      <button class="open-other" role="menuitem" @click="openOther">{{ t("home.open") }}</button>
    </div>
  </div>
</template>
