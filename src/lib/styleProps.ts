/**
 * Validasi nilai gaya/atribut yang boleh ditulis ke index.html oleh editor visual.
 * Pesan dari iframe ber-sandbox tidak tepercaya, jadi semuanya divalidasi di sini (sisi host).
 */

/**
 * Galat operasi sumber. `code` = kategori (dipakai logika/tes); `messageKey` + `params` = pesan untuk
 * pengguna, diterjemahkan oleh `errorText()` di `lib/errors.ts`. `message` berisi kunci (untuk log/tes).
 */
export class DeckSourceError extends Error {
  constructor(
    public code: "invalid" | "not-found" | "script-generated" | "implied" | "not-textual" | "unsupported",
    public messageKey: string,
    public params: Record<string, string | number> = {},
  ) {
    super(messageKey);
  }
}

const bad = (messageKey: string, params: Record<string, string | number> = {}) => new DeckSourceError("invalid", `errors.${messageKey}`, params);

export const STYLE_PROPS = new Set([
  "font-family", "font-size", "font-weight", "font-style", "text-decoration", "color", "background-color",
  "text-align", "line-height", "width", "height", "border-radius", "border", "padding", "opacity",
  "object-fit", "justify-content", "background",
  // Posisi bebas dari editor visual: offset relatif dari slot asli di dalam alur (bukan `absolute`),
  // rotasi lewat `rotate` (bukan `transform`, yang bentrok dengan keyframe data-anim) dan lapisan.
  "position", "left", "top", "rotate", "z-index", "flex",
  // Teks yang diubah ukurannya bebas (skala teks mati): bagian yang melebihi kotak disembunyikan.
  "overflow",
]);

const NUM = String.raw`-?\d+(?:\.\d+)?`;
const LEN = String.raw`${NUM}(?:px|em|rem|%)`;
const COLOR = String.raw`(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)|transparent|currentcolor|[a-zA-Z]{3,20})`;

const ENUMS: Record<string, string[]> = {
  "font-style": ["normal", "italic"],
  "text-decoration": ["none", "underline", "line-through"],
  "text-align": ["left", "center", "right", "justify"],
  "object-fit": ["cover", "contain", "fill", "none"],
  "justify-content": ["flex-start", "center", "flex-end", "space-between", "space-around"],
  // Hanya relative/static: `absolute`/`fixed` mengeluarkan elemen dari alur dan merusak layout flex/grid.
  position: ["relative", "static"],
  // `flex: none` agar width/height hasil resize tidak diciutkan oleh induk flex.
  flex: ["none"],
  overflow: ["hidden", "visible"],
};

/** Batas wajar nilai numerik (px / deg) agar elemen tidak "hilang" jauh di luar stage 1920×1080. */
const RANGES: Record<string, number> = { left: 9999, top: 9999, rotate: 360 };

const PATTERNS: Record<string, RegExp> = {
  "font-size": new RegExp(`^${LEN}$`),
  "font-weight": /^(?:normal|bold|[1-9]00)$/,
  color: new RegExp(`^${COLOR}$`),
  "background-color": new RegExp(`^${COLOR}$`),
  "line-height": new RegExp(`^(?:${NUM}|${LEN})$`),
  width: new RegExp(`^(?:auto|${LEN})$`),
  height: new RegExp(`^(?:auto|${LEN})$`),
  "border-radius": new RegExp(`^${LEN}(?: ${LEN}){0,3}$`),
  padding: new RegExp(`^${LEN}(?: ${LEN}){0,3}$`),
  opacity: /^(?:0|1|0?\.\d+)$/,
  border: new RegExp(`^(?:none|${LEN}\\s+(?:solid|dashed|dotted)\\s+${COLOR})$`),
  left: new RegExp(`^(?:auto|0|${NUM}px)$`),
  top: new RegExp(`^(?:auto|0|${NUM}px)$`),
  rotate: new RegExp(`^${NUM}deg$`),
  "z-index": /^(?:auto|-?\d{1,4})$/,
};

// Karakter aman untuk nilai bebas (font-family, gradient): tanpa url(), ;, {}, <>, backslash.
const FREE = /^[#a-zA-Z0-9%.,()\s"'\-/!+]+$/;
const FORBIDDEN = /url\s*\(|expression|javascript|@import|image-set|var\s*\(/i;

export function validateStyle(prop: string, rawValue: string): string {
  const value = String(rawValue).trim().replace(/\s+/g, " ");
  if (prop === "--delay") {
    if (!/^\d*\.?\d+s$/.test(value)) throw bad("style.delayInvalid", { value });
    return value;
  }
  if (!STYLE_PROPS.has(prop)) throw bad("style.propNotAllowed", { prop });
  if (!value || value.length > 200) throw bad("style.valueInvalid", { prop });
  if (FORBIDDEN.test(value)) throw bad("style.valueForbidden", { prop });
  const enums = ENUMS[prop];
  if (enums) {
    if (!enums.includes(value)) throw bad("style.valueInvalidWith", { prop, value });
    return value;
  }
  const pat = PATTERNS[prop];
  if (pat) {
    if (!pat.test(value)) throw bad("style.valueInvalidWith", { prop, value });
    const limit = RANGES[prop];
    if (limit !== undefined && value !== "auto" && Math.abs(parseFloat(value)) > limit) throw bad("style.valueInvalidWith", { prop, value });
    return value;
  }
  // font-family dan background (warna atau gradient)
  if (!FREE.test(value)) throw bad("style.valueChars", { prop });
  if (prop === "background" && !(new RegExp(`^${COLOR}$`).test(value) || /^(?:linear|radial)-gradient\(/.test(value))) {
    throw bad("style.backgroundKind");
  }
  return value;
}

/** Nilai variabel tema (:root): warna atau daftar font. */
export function validateThemeValue(name: string, rawValue: string): string {
  if (!/^--[a-zA-Z][\w-]{0,40}$/.test(name)) throw bad("style.varNameInvalid", { name });
  const value = String(rawValue).trim().replace(/\s+/g, " ");
  if (!value || value.length > 200 || FORBIDDEN.test(value) || !FREE.test(value)) throw bad("style.varValueInvalid", { name });
  return value;
}

export const ANIMS = ["fade", "fade-up", "zoom", "slide-left"];
const BOOL_ATTRS = ["controls", "autoplay", "data-autoplay", "loop", "muted"];

/** Validasi atribut; `null` = hapus atribut. Boolean = nilai '' (ditulis tanpa `="..."`). */
export function validateAttr(name: string, value: string | null): string | null {
  if (value === null) {
    if (![...BOOL_ATTRS, "src", "alt", "data-anim", "data-goto"].includes(name)) throw bad("attr.notAllowed", { name });
    return null;
  }
  if (BOOL_ATTRS.includes(name)) {
    if (value !== "") throw bad("attr.boolean", { name });
    return "";
  }
  switch (name) {
    case "src":
      if (!/^assets\/[\w.\- /]{1,200}$/.test(value) || value.split("/").some((p) => p === ".." || p === "." || p === "")) {
        throw bad("attr.srcAssets");
      }
      return value;
    case "alt":
      if (value.length > 300) throw bad("attr.altLong");
      return value;
    case "data-anim":
      if (!ANIMS.includes(value)) throw bad("attr.animUnknown");
      return value;
    case "data-goto":
      if (!/^[\w-]{1,60}$/.test(value)) throw bad("attr.gotoInvalid");
      return value;
    default:
      throw bad("attr.notAllowed", { name });
  }
}

export const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
