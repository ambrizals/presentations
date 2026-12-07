<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { SelInfo } from "@/composables/studio/editor/useDeckEditor";
import type { FlowInfo, SlideInfo, ThemeVar } from "@/lib/deckSource";
import ColorField from "@/components/atoms/ColorField.vue";
import FontPicker from "@/components/molecules/FontPicker.vue";
import MenuSelect from "@/components/atoms/MenuSelect.vue";
import NumberField from "@/components/atoms/NumberField.vue";

const props = defineProps<{
  sel: SelInfo | null;
  /** Diagram yang memuat elemen terpilih (null bila bukan bagian diagram). */
  flow: FlowInfo | null;
  editing: boolean;
  /** Resize teks menskalakan font-size. */
  textScale: boolean;
  theme: ThemeVar[];
  slides: SlideInfo[];
  canUndo: boolean;
  canRedo: boolean;
}>();
const emit = defineEmits<{
  style: [style: Record<string, string | null>, key?: string];
  attr: [name: string, value: string | null];
  theme: [name: string, value: string];
  move: [delta: -1 | 1];
  duplicate: [];
  remove: [];
  format: [cmd: "bold" | "italic" | "underline"];
  "replace-media": [];
  geometry: [v: { left?: number; top?: number; width?: number; height?: number; rotate?: number }];
  "reset-position": [];
  "reset-size": [];
  "text-scale": [on: boolean];
  layer: [to: "front" | "forward" | "backward" | "back"];
  "flow-connect": [from: string, to: string, label: string];
  "flow-disconnect": [from: string, to: string];
  undo: [];
  redo: [];
}>();

const { t } = useI18n();
const tab = ref<"element" | "theme">("element");
// Memilih elemen lain di preview membawa kita kembali ke tab Elemen. Hanya saat alamatnya berganti,
// agar pembaruan nilai (mis. saat menggeser warna tema) tidak melempar pengguna keluar dari tab Tema.
const selKey = computed(() => (props.sel ? `${props.sel.slide}:${props.sel.path.join(".")}` : ""));
watch(selKey, (k) => k && (tab.value = "element"));

const KIND = computed<Record<string, string>>(() => ({
  text: t("inspector.kinds.text"), button: t("inspector.kinds.button"), box: t("inspector.kinds.box"), image: t("inspector.kinds.image"),
  video: t("inspector.kinds.video"), audio: t("inspector.kinds.audio"), slide: t("inspector.kinds.slide"),
}));

const p = computed(() => props.sel?.p ?? {});
const a = computed(() => props.sel?.attrs);
const num = (v: string | undefined, d = 0) => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? n : d;
};
const fontSize = computed(() => num(p.value.fontSize, 44));
const lineRatio = computed(() => (p.value.lineHeight === "normal" || !p.value.lineHeight ? 1.2 : num(p.value.lineHeight, 52) / fontSize.value));
const bold = computed(() => parseInt(p.value.fontWeight ?? "400", 10) >= 600);
const italic = computed(() => p.value.fontStyle === "italic");
const underline = computed(() => (p.value.textDecoration ?? "").includes("underline"));
const align = computed(() => ({ start: "left", end: "right" } as Record<string, string>)[p.value.textAlign] ?? p.value.textAlign ?? "left");

const kind = computed(() => props.sel?.kind);
const hasType = computed(() => ["text", "button", "box"].includes(kind.value ?? ""));
const flowNode = computed(() => props.flow?.nodes.find((n) => n.id === props.flow?.node) ?? null);
const hasBox = computed(() => ["button", "box"].includes(kind.value ?? "") || !!flowNode.value);
// Belah ketupat dibuat dengan clip-path sehingga tidak punya garis tepi.
const hasOutline = computed(() => !!flowNode.value && flowNode.value.shape !== "decision");
const outlineWidth = computed(() => num(p.value.borderWidth, 3) || 3);
const targets = computed(() => (props.flow?.nodes ?? []).filter((n) => n.id !== props.flow?.node));
const links = computed(() => (props.flow?.edges ?? []).filter((e) => e.from === props.flow?.node));
const nodeLabel = (id: string) => props.flow?.nodes.find((n) => n.id === id)?.label || id;
const linkTo = ref("");
const linkLabel = ref("");
watch(selKey, () => { linkTo.value = ""; linkLabel.value = ""; });
function connect() {
  if (!props.flow?.node || !linkTo.value) return;
  emit("flow-connect", props.flow.node, linkTo.value, linkLabel.value);
  linkTo.value = "";
  linkLabel.value = "";
}
const isMedia = computed(() => ["video", "audio"].includes(kind.value ?? ""));
const hasSize = computed(() => ["image", "video"].includes(kind.value ?? ""));

const geo = computed(() => props.sel?.geo ?? null);
const LAYERS = computed(() => [
  { to: "front" as const, label: t("inspector.geo.front"), tip: t("inspector.geo.frontTip") },
  { to: "forward" as const, label: t("inspector.geo.forward"), tip: t("inspector.geo.forwardTip") },
  { to: "backward" as const, label: t("inspector.geo.backward"), tip: t("inspector.geo.backwardTip") },
  { to: "back" as const, label: t("inspector.geo.back"), tip: t("inspector.geo.backTip") },
]);

const st = (prop: string, value: string | null, key?: string) => emit("style", { [prop]: value }, key);

const SIZES = [{ l: "S", v: 32 }, { l: "M", v: 44 }, { l: "L", v: 72 }, { l: "XL", v: 110 }];
const ALIGNS = computed(() => [
  { v: "left", label: t("inspector.align.left"), d: "M3 6h18M3 12h12M3 18h16" },
  { v: "center", label: t("inspector.align.center"), d: "M3 6h18M6 12h12M4 18h16" },
  { v: "right", label: t("inspector.align.right"), d: "M3 6h18M9 12h12M5 18h16" },
  { v: "justify", label: t("inspector.align.justify"), d: "M3 6h18M3 12h18M3 18h18" },
]);
const VALIGN = computed(() => [
  { v: "flex-start", label: t("inspector.slide.top") },
  { v: "center", label: t("inspector.slide.middle") },
  { v: "flex-end", label: t("inspector.slide.bottom") },
]);
const ANIMS = computed(() => [
  { value: "", label: t("inspector.anim.none") },
  { value: "fade", label: t("inspector.anim.fade") },
  { value: "fade-up", label: t("inspector.anim.up") },
  { value: "zoom", label: t("inspector.anim.zoom") },
  { value: "slide-left", label: t("inspector.anim.left") },
]);
const FITS = computed(() => [
  { value: "cover", label: t("inspector.media.fits.cover") },
  { value: "contain", label: t("inspector.media.fits.contain") },
  { value: "fill", label: t("inspector.media.fits.fill") },
]);

const gotoOptions = computed(() => [
  { value: "", label: t("inspector.link.none") },
  ...props.slides.map((s) => ({ value: s.id ?? String(s.index + 1), label: `${s.index + 1}. ${s.title}` })),
]);
const delay = computed(() => num(a.value?.delay, 0));

const toggleStyle = (cmd: "bold" | "italic" | "underline") => {
  if (props.editing) return emit("format", cmd);
  if (cmd === "bold") st("font-weight", bold.value ? "normal" : "bold");
  else if (cmd === "italic") st("font-style", italic.value ? "normal" : "italic");
  else st("text-decoration", underline.value ? "none" : "underline");
};

const flag = (name: string, on: boolean) => emit("attr", name, on ? null : "");

// ---- tema
const themeColors = computed(() => props.theme.filter((v) => v.kind === "color"));
const themeFonts = computed(() => props.theme.filter((v) => v.kind === "font"));
const swatches = computed(() => themeColors.value.map((v) => v.value));
const NAMES = ["bg", "fg", "muted", "accent", "ok", "bad", "font"];
const label = (n: string) => {
  const key = n.replace(/^--/, "");
  return NAMES.includes(key) ? t(`inspector.theme.names.${key}`) : key.replace(/-/g, " ");
};
</script>

<template>
  <div class="insp">
    <div class="top">
      <button :disabled="!canUndo" :title="t('inspector.undoTip')" :aria-label="t('common.undo')" @click="emit('undo')">↶</button>
      <button :disabled="!canRedo" :title="t('inspector.redoTip')" :aria-label="t('common.redo')" @click="emit('redo')">↷</button>
      <span class="grow" />
      <button :class="{ on: tab === 'element' }" @click="tab = 'element'">{{ t("inspector.tabs.element") }}</button>
      <button :class="{ on: tab === 'theme' }" @click="tab = 'theme'">{{ t("inspector.tabs.theme") }}</button>
    </div>

    <div class="body">
      <template v-if="tab === 'element'">
        <p v-if="!sel" class="hint">
          {{ t("inspector.hint") }}
        </p>

        <template v-else>
          <div class="selhead"><b>{{ KIND[sel.kind] }}</b> <code>&lt;{{ sel.tag }}&gt;</code></div>
          <p v-if="sel.generated" class="warn">
            {{ t("inspector.generated") }}
          </p>

          <fieldset :disabled="!!sel.generated">
            <!-- Teks -->
            <section v-if="hasType" class="grp">
              <h4>{{ t("inspector.text.title") }}</h4>
              <div class="row"><label>{{ t("inspector.text.font") }}</label><FontPicker :model-value="p.fontFamily ?? ''" @update:model-value="(v) => st('font-family', v)" /></div>
              <div class="row">
                <label>{{ t("inspector.text.size") }}</label>
                <div class="ctl">
                  <NumberField :model-value="fontSize" :min="8" :max="400" :step="2" unit="px" @update:model-value="(v) => st('font-size', `${v}px`)" />
                  <div class="chips">
                    <button v-for="s in SIZES" :key="s.l" :class="{ on: Math.round(fontSize) === s.v }" :title="`${s.v}px`" @click="st('font-size', `${s.v}px`)">{{ s.l }}</button>
                  </div>
                </div>
              </div>
              <div class="row">
                <label>{{ t("inspector.text.style") }}</label>
                <div class="ctl">
                  <button class="fmt" :class="{ on: bold }" :title="t('inspector.text.bold')" :aria-label="t('inspector.text.bold')" @click="toggleStyle('bold')"><b>B</b></button>
                  <button class="fmt" :class="{ on: italic }" :title="t('inspector.text.italic')" :aria-label="t('inspector.text.italic')" @click="toggleStyle('italic')"><i>I</i></button>
                  <button class="fmt" :class="{ on: underline }" :title="t('inspector.text.underline')" :aria-label="t('inspector.text.underline')" @click="toggleStyle('underline')"><u>U</u></button>
                </div>
              </div>
              <div class="row">
                <label>{{ t("inspector.text.align") }}</label>
                <div class="ctl">
                  <button v-for="al in ALIGNS" :key="al.v" class="fmt" :class="{ on: align === al.v }" :title="al.label" :aria-label="al.label" @click="st('text-align', al.v)">
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path :d="al.d" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
                  </button>
                </div>
              </div>
              <div class="row"><label>{{ t("inspector.text.color") }}</label><ColorField :model-value="p.color ?? ''" :swatches="swatches" @update:model-value="(v) => st('color', v)" /></div>
              <div class="row">
                <label>{{ t("inspector.text.lineHeight") }}</label>
                <NumberField :model-value="lineRatio" :min="0.8" :max="3" :step="0.1" :decimals="1" @update:model-value="(v) => st('line-height', String(v))" />
              </div>
            </section>

            <!-- Kotak / tombol -->
            <section v-if="hasBox" class="grp">
              <h4>{{ t("inspector.box.title") }}</h4>
              <div class="row">
                <label>{{ t("inspector.box.background") }}</label>
                <ColorField clearable :model-value="p.backgroundColor ?? ''" :swatches="swatches" @update:model-value="(v) => st('background-color', v)" @clear="st('background-color', 'transparent')" />
              </div>
              <div v-if="hasOutline" class="row">
                <label>{{ t("inspector.flow.outline") }}</label>
                <ColorField :model-value="p.borderColor ?? ''" :swatches="swatches" @update:model-value="(v) => st('border', `${outlineWidth}px solid ${v}`)" />
              </div>
              <div v-if="!flowNode" class="row"><label>{{ t("inspector.box.radius") }}</label><NumberField :model-value="num(p.borderRadius)" :min="0" :max="400" :step="4" unit="px" @update:model-value="(v) => st('border-radius', `${v}px`)" /></div>
              <div class="row"><label>{{ t("inspector.box.padding") }}</label><NumberField :model-value="num(p.padding)" :min="0" :max="400" :step="4" unit="px" @update:model-value="(v) => st('padding', `${v}px`)" /></div>
              <div class="row">
                <label>{{ t("inspector.box.opacity") }}</label>
                <input type="range" min="0.1" max="1" step="0.05" :value="num(p.opacity, 1)" @input="st('opacity', String(($event.target as HTMLInputElement).value))" />
              </div>
            </section>

            <!-- Tautan tombol -->
            <section v-if="kind === 'button'" class="grp">
              <h4>{{ t("inspector.link.title") }}</h4>
              <div class="row">
                <label>{{ t("inspector.link.goes") }}</label>
                <MenuSelect field :up="false" :min-width="240" :model-value="a?.goto ?? ''" :options="gotoOptions" :aria-label="t('inspector.link.aria')" @update:model-value="(v) => emit('attr', 'data-goto', v || null)" />
              </div>
            </section>

            <!-- Gambar / video -->
            <section v-if="hasSize" class="grp">
              <h4>{{ kind === "image" ? t("inspector.media.image") : t("inspector.media.video") }}</h4>
              <div class="row"><label>{{ t("inspector.media.file") }}</label><button @click="emit('replace-media')">{{ t("inspector.media.replace") }}</button></div>
              <div class="row">
                <label>{{ t("inspector.media.width") }}</label>
                <div class="ctl">
                  <button @click="st('width', '100%')">{{ t("inspector.media.full") }}</button>
                  <button @click="st('width', 'auto')">{{ t("inspector.media.auto") }}</button>
                </div>
              </div>
              <div class="row"><label>{{ t("inspector.media.radius") }}</label><NumberField :model-value="num(p.borderRadius)" :min="0" :max="400" :step="4" unit="px" @update:model-value="(v) => st('border-radius', `${v}px`)" /></div>
              <div v-if="sel.tag === 'img'" class="row">
                <label>{{ t("inspector.media.fit") }}</label>
                <MenuSelect field :up="false" :model-value="p.objectFit || 'cover'" :options="FITS" :aria-label="t('inspector.media.fitAria')" @update:model-value="(v) => st('object-fit', v)" />
              </div>
              <div v-if="sel.tag === 'img'" class="row">
                <label>{{ t("inspector.media.alt") }}</label>
                <input class="text" :value="a?.alt ?? ''" :placeholder="t('inspector.media.altPlaceholder')" @change="emit('attr', 'alt', ($event.target as HTMLInputElement).value)" />
              </div>
            </section>

            <!-- Media -->
            <section v-if="isMedia" class="grp">
              <h4>{{ t("inspector.playback.title") }}</h4>
              <div v-if="kind === 'audio'" class="row"><label>{{ t("inspector.media.file") }}</label><button @click="emit('replace-media')">{{ t("inspector.media.replace") }}</button></div>
              <div class="row"><label>{{ t("inspector.playback.controls") }}</label><button :class="{ on: a?.controls }" @click="flag('controls', !!a?.controls)">{{ a?.controls ? t("inspector.playback.shown") : t("inspector.playback.hidden") }}</button></div>
              <div class="row"><label>{{ t("inspector.playback.autoplay") }}</label><button :class="{ on: a?.autoplay }" @click="flag('data-autoplay', !!a?.autoplay)">{{ a?.autoplay ? t("inspector.playback.autoplayOn") : t("inspector.playback.off") }}</button></div>
              <div class="row"><label>{{ t("inspector.playback.loop") }}</label><button :class="{ on: a?.loop }" @click="flag('loop', !!a?.loop)">{{ a?.loop ? t("inspector.playback.yes") : t("inspector.playback.no") }}</button></div>
              <div v-if="kind === 'video'" class="row"><label>{{ t("inspector.playback.muted") }}</label><button :class="{ on: a?.muted }" @click="flag('muted', !!a?.muted)">{{ a?.muted ? t("inspector.playback.yes") : t("inspector.playback.no") }}</button></div>
            </section>

            <!-- Slide -->
            <section v-if="kind === 'slide'" class="grp">
              <h4>{{ t("inspector.slide.title") }}</h4>
              <div class="row">
                <label>{{ t("inspector.slide.background") }}</label>
                <ColorField clearable :model-value="p.backgroundColor ?? ''" :swatches="swatches" @update:model-value="(v) => st('background-color', v)" @clear="st('background-color', null)" />
              </div>
              <div class="row">
                <label>{{ t("inspector.slide.content") }}</label>
                <div class="ctl">
                  <button v-for="v in VALIGN" :key="v.v" :class="{ on: (p.justifyContent || 'center') === v.v }" @click="st('justify-content', v.v)">{{ v.label }}</button>
                </div>
              </div>
            </section>

            <!-- Posisi, ukuran, rotasi, lapisan -->
            <!-- Diagram: konektor dari bentuk terpilih -->
            <section v-if="flowNode" class="grp">
              <h4>{{ t("inspector.flow.title") }}</h4>
              <ul v-if="links.length" class="links">
                <li v-for="e in links" :key="e.to">
                  <span>{{ e.label ? t("inspector.flow.linkLabeled", { to: nodeLabel(e.to), label: e.label }) : nodeLabel(e.to) }}</span>
                  <button :aria-label="t('inspector.flow.disconnect', { to: nodeLabel(e.to) })" :data-tip="t('inspector.flow.disconnect', { to: nodeLabel(e.to) })" @click="emit('flow-disconnect', e.from, e.to)">×</button>
                </li>
              </ul>
              <p v-else class="hint">{{ t("inspector.flow.none") }}</p>
              <div class="row">
                <label>{{ t("inspector.flow.to") }}</label>
                <select v-model="linkTo" :disabled="!targets.length">
                  <option value="">{{ t("inspector.flow.pick") }}</option>
                  <option v-for="n in targets" :key="n.id" :value="n.id">{{ n.label || n.id }}</option>
                </select>
              </div>
              <div class="row">
                <label>{{ t("inspector.flow.label") }}</label>
                <input v-model="linkLabel" type="text" maxlength="80" :placeholder="t('inspector.flow.labelHint')" @keydown.enter="connect" />
              </div>
              <div class="row"><button :disabled="!linkTo" @click="connect">{{ t("inspector.flow.connect") }}</button></div>
            </section>

            <section v-if="kind !== 'slide' && geo && geo.canMove" class="grp">
              <h4>{{ t("inspector.geo.title") }}</h4>
              <div class="row"><label>{{ t("inspector.geo.x") }}</label><NumberField :model-value="geo.left" :min="-9999" :max="9999" :step="1" :decimals="1" unit="px" @update:model-value="(v) => emit('geometry', { left: v })" /></div>
              <div class="row"><label>{{ t("inspector.geo.y") }}</label><NumberField :model-value="geo.top" :min="-9999" :max="9999" :step="1" :decimals="1" unit="px" @update:model-value="(v) => emit('geometry', { top: v })" /></div>
              <template v-if="geo.canResize">
                <div class="row"><label>{{ t("inspector.geo.width") }}</label><NumberField :model-value="geo.w" :min="8" :max="9999" :step="10" :decimals="1" unit="px" @update:model-value="(v) => emit('geometry', { width: v })" /></div>
                <div class="row"><label>{{ t("inspector.geo.height") }}</label><NumberField :model-value="geo.h" :min="8" :max="9999" :step="10" :decimals="1" unit="px" @update:model-value="(v) => emit('geometry', { height: v })" /></div>
              </template>
              <div v-if="geo.canRotate" class="row"><label>{{ t("inspector.geo.rotate") }}</label><NumberField :model-value="geo.rotate" :min="-360" :max="360" :step="5" :decimals="1" unit="°" @update:model-value="(v) => emit('geometry', { rotate: v })" /></div>
              <div class="row">
                <label>{{ t("inspector.geo.layer") }}</label>
                <div class="ctl">
                  <button v-for="l in LAYERS" :key="l.to" :title="l.tip" @click="emit('layer', l.to)">{{ l.label }}</button>
                </div>
              </div>
              <label v-if="kind === 'text' && geo.canResize" class="check" :title="t('inspector.geo.scaleTextTip')">
                <input type="checkbox" :checked="textScale" @change="emit('text-scale', ($event.target as HTMLInputElement).checked)" />
                <span>{{ t("inspector.geo.scaleText") }}</span>
              </label>
              <div class="actions">
                <button :disabled="!geo.moved" :title="t('inspector.geo.resetPositionTip')" @click="emit('reset-position')">{{ t("inspector.geo.resetPosition") }}</button>
                <button v-if="geo.canResize" :disabled="!geo.sized" :title="t('inspector.geo.resetSizeTip')" @click="emit('reset-size')">{{ t("inspector.geo.resetSize") }}</button>
              </div>
              <p class="hint">{{ t("inspector.geo.hint") }}</p>
            </section>

            <!-- Animasi + aksi -->
            <template v-if="kind !== 'slide'">
              <section class="grp">
                <h4>{{ t("inspector.anim.title") }}</h4>
                <div class="row"><label>{{ t("inspector.anim.kind") }}</label><MenuSelect field :up="false" :model-value="a?.anim ?? ''" :options="ANIMS" :aria-label="t('inspector.anim.title')" @update:model-value="(v) => emit('attr', 'data-anim', v || null)" /></div>
                <div v-if="a?.anim" class="row">
                  <label>{{ t("inspector.anim.delay") }}</label>
                  <NumberField :model-value="delay" :min="0" :max="5" :step="0.1" :decimals="1" :unit="t('inspector.anim.seconds')" @update:model-value="(v) => st('--delay', v > 0 ? `${v}s` : null)" />
                </div>
              </section>
              <section class="grp actions">
                <button :title="t('inspector.actions.upTip')" @click="emit('move', -1)">{{ t("inspector.actions.up") }}</button>
                <button :title="t('inspector.actions.downTip')" @click="emit('move', 1)">{{ t("inspector.actions.down") }}</button>
                <button :title="t('inspector.actions.duplicateTip')" @click="emit('duplicate')">{{ t("inspector.actions.duplicate") }}</button>
                <button class="danger" :title="t('inspector.actions.removeTip')" @click="emit('remove')">{{ t("inspector.actions.remove") }}</button>
              </section>
            </template>
          </fieldset>
        </template>
      </template>

      <template v-else>
        <p v-if="!themeColors.length && !themeFonts.length" class="hint">
          <i18n-t keypath="inspector.theme.empty" tag="span"><template #root><code>:root</code></template></i18n-t>
        </p>
        <section v-if="themeColors.length" class="grp">
          <h4>{{ t("inspector.theme.colors") }}</h4>
          <div v-for="tv in themeColors" :key="tv.name" class="row">
            <label>{{ label(tv.name) }}</label>
            <ColorField :model-value="tv.value" :swatches="swatches" @update:model-value="(v) => emit('theme', tv.name, v)" />
          </div>
        </section>
        <section v-if="themeFonts.length" class="grp">
          <h4>{{ t("inspector.theme.fonts") }}</h4>
          <div v-for="tv in themeFonts" :key="tv.name" class="row">
            <label>{{ label(tv.name) }}</label>
            <FontPicker :model-value="tv.value" @update:model-value="(v) => emit('theme', tv.name, v)" />
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.insp { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.top { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--border); }
.top button { padding: 3px 10px; font-size: 12.5px; }
.grow { flex: 1; }
.body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px 24px; }
fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
fieldset:disabled { opacity: .5; }
.links { list-style: none; margin: 4px 0 8px; padding: 0; display: grid; gap: 4px; }
.links li { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
.links button { padding: 0 8px; font-size: 15px; line-height: 20px; }
.check { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: 13px; cursor: pointer; }
.hint { color: var(--muted); font-size: 13px; line-height: 1.5; margin: 6px 0; }
.warn { margin: 6px 0 10px; padding: 8px 10px; border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 8px; font-size: 12.5px; line-height: 1.45; }
.selhead { font-size: 13px; margin-bottom: 4px; }
.selhead code { color: var(--muted); font-size: 12px; }
.grp { padding: 10px 0; border-bottom: 1px solid var(--border); display: grid; gap: 9px; }
.grp:last-child { border-bottom: 0; }
.grp h4 { margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.row { display: grid; grid-template-columns: 82px 1fr; align-items: center; gap: 8px; min-width: 0; }
.row > label { font-size: 12.5px; color: var(--muted); }
.ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.chips { display: inline-flex; gap: 4px; }
.row button, .chips button { padding: 3px 9px; font-size: 12px; }
.fmt { width: 30px; height: 28px; padding: 0; display: inline-grid; place-items: center; }
.text { width: 100%; padding: 5px 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; font-size: 12.5px; }
input[type="range"] { width: 100%; accent-color: var(--accent); }
.actions { grid-template-columns: 1fr 1fr; }
div.actions { display: grid; gap: 6px; margin-top: 4px; }
.actions button { padding: 5px 8px; font-size: 12.5px; }
.danger { color: #d93025; border-color: color-mix(in srgb, #d93025 55%, var(--border)); }
</style>
