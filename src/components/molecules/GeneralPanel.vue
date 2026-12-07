<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useLocale } from "@/i18n/useLocale";
import type { LocaleCode } from "@/i18n/locales";
import MenuSelect from "@/components/atoms/MenuSelect.vue";

const { t } = useI18n();
const { locale, languages, setLocale } = useLocale();

const options = computed(() => languages.map((l) => ({ value: l.code, label: l.label })));
</script>

<template>
  <section class="panel">
    <h2>{{ t("settings.general.title") }}</h2>

    <label>
      {{ t("settings.general.language") }}
      <MenuSelect
        field
        :up="false"
        :min-width="240"
        :model-value="locale"
        :options="options"
        :aria-label="t('settings.general.language')"
        @update:model-value="(code) => setLocale(code as LocaleCode)"
      />
    </label>
    <p class="muted">{{ t("settings.general.languageHint") }}</p>
  </section>
</template>

<style scoped>
.panel { display: grid; gap: 12px; align-content: start; font-size: 13px; }
h2 { margin: 0 0 2px; font-size: 17px; }
label { display: grid; gap: 4px; color: var(--muted); }
.muted { margin: 0; font-size: 12px; color: var(--muted); }
</style>
