import { t } from "../i18n";

/**
 * Judul thread bawaan disimpan sebagai token (bukan teks), agar tampil dalam bahasa aktif.
 * Judul turunan dari pesan pengguna atau hasil rename tersimpan sebagai teks biasa.
 */
export const TITLE_UNTITLED = "@untitled";
export const TITLE_LEGACY = "@legacy";

export function threadTitle(title: string): string {
  if (title === TITLE_UNTITLED || !title) return t("chat.threads.untitled");
  if (title === TITLE_LEGACY) return t("chat.threads.legacy");
  return title;
}

/** Data lama menyimpan judul bawaan sebagai teks Indonesia; petakan ke token. */
export function normalizeStoredTitle(title: string): string {
  if (title === "Percakapan baru") return TITLE_UNTITLED;
  if (title === "Percakapan sebelumnya") return TITLE_LEGACY;
  return title;
}
