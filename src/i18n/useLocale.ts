import { computed } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { i18n } from ".";
import { LANGUAGES, detectLocale, isLocale, type LocaleCode } from "./locales";

function apply(code: LocaleCode) {
  i18n.global.locale.value = code;
  document.documentElement.lang = code;
}

/** Dipanggil sebelum aplikasi dipasang: bahasa tersimpan, atau bahasa sistem bila belum pernah memilih. */
export async function initLocale(): Promise<LocaleCode> {
  let saved: unknown = null;
  try {
    saved = await invoke<string | null>("app_get_language");
  } catch {
    /* di luar Tauri atau store belum ada: pakai deteksi */
  }
  const code = isLocale(saved) ? saved : detectLocale(navigator.language);
  apply(code);
  return code;
}

export function useLocale() {
  const locale = computed(() => i18n.global.locale.value as LocaleCode);

  /** Berlaku seketika; disimpan agar diingat pada peluncuran berikutnya. */
  async function setLocale(code: LocaleCode) {
    if (!isLocale(code)) return;
    apply(code);
    try {
      await invoke("app_set_language", { language: code });
    } catch (e) {
      console.error("app_set_language:", e);
    }
  }

  return { locale, languages: LANGUAGES, setLocale };
}
