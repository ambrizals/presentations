import { createI18n } from "vue-i18n";
import { DEFAULT_LOCALE, type LocaleCode } from "./locales";

type Tree = { [key: string]: string | Tree };

/**
 * Setiap berkas `locales/<bahasa>/<area>.json` menjadi namespace `<area>` (mis. `home.json` -> `home.title`).
 * Berkas digabung otomatis; menambah area cukup menambah berkas di tiap bahasa.
 */
function load(files: Record<string, Tree>): Tree {
  const out: Tree = {};
  for (const [path, content] of Object.entries(files)) {
    const area = path.split("/").pop()!.replace(/\.json$/, "");
    out[area] = content;
  }
  return out;
}

const en = load(import.meta.glob("./locales/en/*.json", { eager: true, import: "default" }) as Record<string, Tree>);
const id = load(import.meta.glob("./locales/id/*.json", { eager: true, import: "default" }) as Record<string, Tree>);

export const i18n = createI18n({
  legacy: false,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  messages: { en, id },
  // Pesan hilang jangan membanjiri konsol; tes paritas yang menjaga kelengkapan.
  missingWarn: false,
  fallbackWarn: false,
});

/** `t()` untuk kode di luar komponen (composable, lib). Reaktif terhadap pergantian bahasa. */
export const t = i18n.global.t;

export const currentLocale = () => i18n.global.locale.value as LocaleCode;
