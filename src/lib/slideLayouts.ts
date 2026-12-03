import { t } from "../i18n";
import { escapeText } from "./styleProps";

/** Layout slide siap pakai. Memakai kelas template (h1/h2/p/ul/.row/button.btn) agar mengikuti tema. */
export interface SlideLayout {
  id: string;
  label: string;
  hint: string;
  html: string;
}

/** Teks isi slide mengikuti bahasa UI saat layout ditampilkan/disisipkan. */
export function slideLayouts(): SlideLayout[] {
  return [
    {
      id: "title",
      label: t("templates.layouts.title.label"),
      hint: t("templates.layouts.title.hint"),
      html: `<section class="slide">
  <h1 data-anim="fade-up">${escapeText(t("templates.layouts.title.heading"))}</h1>
  <p class="muted" data-anim="fade-up" style="--delay: .2s">${escapeText(t("templates.layouts.title.sub"))}</p>
</section>`,
    },
    {
      id: "bullets",
      label: t("templates.layouts.bullets.label"),
      hint: t("templates.layouts.bullets.hint"),
      html: `<section class="slide">
  <h2>${escapeText(t("templates.layouts.bullets.heading"))}</h2>
  <ul>
    <li>${escapeText(t("templates.layouts.bullets.p1"))}</li>
    <li>${escapeText(t("templates.layouts.bullets.p2"))}</li>
    <li>${escapeText(t("templates.layouts.bullets.p3"))}</li>
  </ul>
</section>`,
    },
    {
      id: "text",
      label: t("templates.layouts.text.label"),
      hint: t("templates.layouts.text.hint"),
      html: `<section class="slide">
  <h2>${escapeText(t("templates.layouts.text.heading"))}</h2>
  <p>${escapeText(t("templates.layouts.text.body"))}</p>
</section>`,
    },
    {
      id: "closing",
      label: t("templates.layouts.closing.label"),
      hint: t("templates.layouts.closing.hint"),
      html: `<section class="slide">
  <h2>${escapeText(t("templates.layouts.closing.heading"))}</h2>
  <p class="muted">${escapeText(t("templates.layouts.closing.sub"))}</p>
</section>`,
    },
  ];
}
