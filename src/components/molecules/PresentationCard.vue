<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useRecent, type Presentation } from "@/composables/shared/useRecent";
import { slideUrl } from "@/lib/slideUrl";

const { t } = useI18n();
const props = defineProps<{ item: Presentation }>();
const router = useRouter();
const { remove, reveal } = useRecent();
const edit = () => router.push({ name: "studio", params: { id: props.item.id } });
const thumb = computed(() => (props.item.thumbnail && !props.item.missing ? slideUrl(props.item.id, props.item.thumbnail) : null));
</script>

<template>
  <div v-if="item.missing" class="card missing" :title="item.path">
    <div class="thumb"><span>{{ item.title.charAt(0).toUpperCase() }}</span></div>
    <div class="body">
      <h3>{{ item.title }}</h3>
      <p class="warn">{{ t("home.missing") }}</p>
      <small>{{ item.path }}</small>
      <button class="rm" @click.stop="remove(item)">{{ t("home.remove") }}</button>
    </div>
  </div>
  <RouterLink v-else class="card" :to="{ name: 'present', params: { id: item.id } }" :title="item.path">
    <div class="thumb">
      <img v-if="thumb" :src="thumb" alt="" />
      <span v-else>{{ item.title.charAt(0).toUpperCase() }}</span>
    </div>
    <div class="body">
      <h3>{{ item.title }}</h3>
      <p v-if="item.description">{{ item.description }}</p>
      <button class="edit" @click.prevent.stop="edit">{{ t("home.edit") }}</button>
      <small v-if="item.author || item.date">{{ [item.author, item.date].filter(Boolean).join(" · ") }}</small>
      <div class="actions">
        <button @click.prevent.stop="reveal(item)">{{ t("home.reveal") }}</button>
        <button @click.prevent.stop="remove(item)">{{ t("home.remove") }}</button>
      </div>
    </div>
  </RouterLink>
</template>
