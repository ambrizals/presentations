<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import type { Presentation } from "../composables/useLibrary";
import { slideUrl } from "../lib/slideUrl";

const { t } = useI18n();
const props = defineProps<{ item: Presentation }>();
const router = useRouter();
const edit = () => router.push({ name: "studio", params: { id: props.item.id } });
const thumb = computed(() => (props.item.thumbnail ? slideUrl(props.item.id, props.item.thumbnail) : null));
</script>

<template>
  <RouterLink class="card" :to="{ name: 'present', params: { id: item.id } }">
    <div class="thumb">
      <img v-if="thumb" :src="thumb" alt="" />
      <span v-else>{{ item.title.charAt(0).toUpperCase() }}</span>
    </div>
    <div class="body">
      <h3>{{ item.title }}</h3>
      <p v-if="item.description">{{ item.description }}</p>
      <button class="edit" @click.prevent.stop="edit">{{ t("home.edit") }}</button>
      <small v-if="item.author || item.date">{{ [item.author, item.date].filter(Boolean).join(" · ") }}</small>
    </div>
  </RouterLink>
</template>
