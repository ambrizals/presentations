import { currentLocale, t } from "../i18n";

/** Waktu relatif singkat untuk daftar thread, dalam bahasa aktif (Intl menangani "kemarin"/"yesterday", dst.). */
export function timeAgo(ts: number, now = Date.now(), locale: string = currentLocale()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return t("chat.time.justNow");
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const m = Math.round(s / 60);
  if (m < 60) return rtf.format(-m, "minute");
  const h = Math.round(m / 60);
  if (h < 24) return rtf.format(-h, "hour");
  const d = Math.round(h / 24);
  if (d < 7) return rtf.format(-d, "day");
  return new Date(ts).toLocaleDateString(locale, { day: "numeric", month: "short" });
}
