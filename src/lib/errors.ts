import { i18n, t } from "../i18n";
import { DeckSourceError } from "./styleProps";

/** Galat terstruktur dari Rust (`AppError`): kode + parameter, diterjemahkan di frontend. */
export interface CodedError {
  code: string;
  params?: Record<string, string | number>;
}

const isCoded = (e: unknown): e is CodedError =>
  !!e && typeof e === "object" && typeof (e as CodedError).code === "string" && !(e instanceof Error);

/** Teks galat untuk ditampilkan, dalam bahasa aktif. Menerima galat Rust, DeckSourceError, Error, atau string. */
export function errorText(e: unknown): string {
  if (e instanceof DeckSourceError) return e.messageKey ? t(e.messageKey, e.params ?? {}) : e.message;
  if (isCoded(e)) {
    const key = `errors.${e.code}`;
    // `{suffix}` = ": <detail>" bila galat membawa detail mentah dari sistem/penyedia (tidak diterjemahkan).
    const params = { ...(e.params ?? {}), suffix: e.params?.detail ? `: ${e.params.detail}` : "" };
    return i18n.global.te(key) ? t(key, params) : t("errors.unknown", { code: e.code });
  }
  if (e instanceof Error) return e.message;
  return typeof e === "string" ? e : String(e);
}
