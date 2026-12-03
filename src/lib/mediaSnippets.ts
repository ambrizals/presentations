import { t } from "../i18n";
import { escapeText } from "./styleProps";

/** Snippet HTML untuk media dan blok dasar yang disisipkan editor visual. */
export type MediaKind = "image" | "video" | "audio";

const EXT: Record<string, MediaKind> = {
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
  mp4: "video", webm: "video", mp3: "audio", wav: "audio", ogg: "audio", m4a: "audio",
};

export const MEDIA_EXTENSIONS = Object.keys(EXT);

export function mediaKind(path: string): MediaKind | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return EXT[ext] ?? null;
}

/** `rel` = hasil impor (`assets/...`), sudah aman: slug ASCII tanpa tanda kutip. */
export function mediaSnippet(rel: string): string | null {
  switch (mediaKind(rel)) {
    case "image":
      return `<img src="${rel}" alt="" style="width: 640px">`;
    case "video":
      return `<video src="${rel}" controls style="width: 960px"></video>`;
    case "audio":
      return `<audio src="${rel}" controls></audio>`;
    default:
      return null;
  }
}

/** Blok dasar yang disisipkan editor; teksnya mengikuti bahasa UI saat disisipkan. */
export function blocks() {
  return {
    title: `<h2>${escapeText(t("templates.blocks.title"))}</h2>`,
    text: `<p>${escapeText(t("templates.blocks.text"))}</p>`,
    list: `<ul>\n  <li>${escapeText(t("templates.blocks.p1"))}</li>\n  <li>${escapeText(t("templates.blocks.p2"))}</li>\n</ul>`,
    button: (target: string) => `<button class="btn" data-goto="${target}">${escapeText(t("templates.blocks.button"))}</button>`,
  };
}
