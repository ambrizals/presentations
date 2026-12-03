<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";

const props = defineProps<{ modelValue: string; language: "html" | "json" }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const host = ref<HTMLDivElement | null>(null);
let view: EditorView | null = null;
let applying = false;
const theme = new Compartment();
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const themeExt = () => (dark.matches ? oneDark : []);
const onTheme = () => view?.dispatch({ effects: theme.reconfigure(themeExt()) });

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        basicSetup,
        props.language === "html" ? html() : json(),
        EditorView.lineWrapping,
        theme.of(themeExt()),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !applying) emit("update:modelValue", u.state.doc.toString());
        }),
      ],
    }),
  });
  dark.addEventListener("change", onTheme);
});

// Perubahan dari luar (AI, restore, file berubah) menggantikan dokumen tanpa memancarkan event.
watch(
  () => props.modelValue,
  (value) => {
    if (!view || value === view.state.doc.toString()) return;
    applying = true;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    applying = false;
  },
);

onBeforeUnmount(() => {
  dark.removeEventListener("change", onTheme);
  view?.destroy();
});
</script>

<template>
  <div ref="host" class="cm-host" />
</template>

<style scoped>
.cm-host { height: 100%; min-height: 0; }
.cm-host :deep(.cm-editor) { height: 100%; font-size: 13px; }
.cm-host :deep(.cm-scroller) { overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
