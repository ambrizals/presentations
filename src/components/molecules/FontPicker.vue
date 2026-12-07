<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { FONT_PRESETS, matchFont } from "@/lib/fonts";
import MenuSelect from "@/components/atoms/MenuSelect.vue";

const { t } = useI18n();
const props = defineProps<{ modelValue: string }>();
const emit = defineEmits<{ "update:modelValue": [stack: string] }>();

const current = computed(() => matchFont(props.modelValue));
const CUSTOM = "__custom__";
const options = computed(() => [
  ...(current.value ? [] : [{ value: CUSTOM, label: props.modelValue.split(",")[0].replace(/["']/g, "").trim() || t("fonts.custom") }]),
  ...FONT_PRESETS.map((f) => ({ value: f.id, label: t(`fonts.${f.id}`) })),
]);

function pick(id: string) {
  const f = FONT_PRESETS.find((x) => x.id === id);
  if (f) emit("update:modelValue", f.stack);
}
</script>

<template>
  <MenuSelect field :up="false" :min-width="220" :model-value="current?.id ?? CUSTOM" :options="options" :aria-label="t('inspector.text.font')" @update:model-value="pick" />
</template>
