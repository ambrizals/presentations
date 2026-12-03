/** Bahasa yang didukung. Label ditulis dalam bahasa itu sendiri agar bisa dikenali siapa pun. */
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "id", label: "Bahasa Indonesia" },
] as const;

export type LocaleCode = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LOCALE: LocaleCode = "en";

export const isLocale = (v: unknown): v is LocaleCode => LANGUAGES.some((l) => l.code === v);

/** Bahasa sistem -> bahasa aplikasi. `id*` -> Indonesia, selain itu Inggris. */
export function detectLocale(systemLanguage: string | undefined | null): LocaleCode {
  const tag = (systemLanguage ?? "").toLowerCase();
  return tag === "id" || tag.startsWith("id-") || tag === "in" ? "id" : DEFAULT_LOCALE;
}
