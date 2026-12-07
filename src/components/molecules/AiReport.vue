<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { AiReport } from "@/lib/aiReport";
import { renderMarkdown } from "@/lib/markdown";

const props = defineProps<{ report: AiReport; busy: boolean }>();
const emit = defineEmits<{ goto: [index: number]; suggest: [text: string] }>();
const { t } = useI18n();

const MAX_SHOWN = 6;
const slideChanges = computed(() => props.report.changes.slice(0, MAX_SHOWN));
const hidden = computed(() => Math.max(0, props.report.changes.length - MAX_SHOWN));
const empty = computed(() => !props.report.changes.length && !props.report.assets.length && !props.report.meta);
</script>

<template>
  <div class="report">
    <div v-if="report.summary" class="md" v-html="renderMarkdown(report.summary)" />

    <section v-if="!empty" class="changes" :aria-label="t('chat.report.changes')">
      <h4>{{ t("chat.report.changes") }}</h4>
      <ul>
        <li v-for="c in slideChanges" :key="`${c.kind}-${c.index}-${c.title}`" :class="c.kind">
          <span class="badge">{{ t(`chat.report.${c.kind}`) }}</span>
          <button v-if="c.kind !== 'removed'" type="button" class="link" :title="t('chat.report.show')" @click="emit('goto', c.index)">{{ t("chat.report.slide", { n: c.index + 1, title: c.title }) }}</button>
          <span v-else>{{ t("chat.report.slideRemoved", { title: c.title }) }}</span>
        </li>
        <li v-if="hidden" class="info">{{ t("chat.report.more", { n: hidden }) }}</li>
        <li v-if="report.assets.length" class="info">{{ t("chat.report.assets", { files: report.assets.join(", ") }) }}</li>
        <li v-if="report.meta" class="info">{{ t("chat.report.meta") }}</li>
        <li v-if="!report.changes.length" class="info">{{ t("chat.report.noSlides") }}</li>
      </ul>
    </section>

    <section v-if="report.suggestions.length" class="next">
      <p class="lead">{{ report.lead || t("chat.report.next") }}</p>
      <div class="chips">
        <button v-for="s in report.suggestions" :key="s" type="button" class="chip" :disabled="busy" @click="emit('suggest', s)">{{ s }}</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.report { display: grid; gap: 10px; }
.changes h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.changes ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; font-size: 13px; }
.changes li { display: flex; align-items: baseline; gap: 8px; }
.badge { flex: none; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
.added .badge { color: #16a34a; border-color: currentColor; }
.changed .badge { color: var(--accent); border-color: currentColor; }
.removed .badge { color: #d93025; border-color: currentColor; }
.link { padding: 0; border: 0; background: none; color: var(--accent); font: inherit; text-align: left; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.info { color: var(--muted); }
.lead { margin: 0 0 6px; font-size: 13px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { padding: 5px 10px; font-size: 12.5px; border-radius: 999px; text-align: left; }
</style>
