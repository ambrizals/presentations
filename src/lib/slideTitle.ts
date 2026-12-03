import { t } from "../i18n";
import type { SlideInfo } from "./deckSource";

/** Judul slide untuk ditampilkan: judul dari isi deck, atau "Slide N" (diterjemahkan) bila tidak ada. */
export const slideTitle = (s: SlideInfo) => s.title || t("studio.slides.n", { n: s.index + 1 });
