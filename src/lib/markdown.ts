import { marked } from "marked";
import DOMPurify from "dompurify";

marked.setOptions({ gfm: true, breaks: true });

// Tautan dibuat inert: klik tidak boleh menavigasi webview aplikasi.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    const href = node.getAttribute("href");
    node.removeAttribute("href");
    node.removeAttribute("target");
    if (href) node.setAttribute("title", href);
  }
});

/** Markdown (balasan AI) -> HTML aman. Sumbernya tak tepercaya, jadi selalu disanitasi. */
export function renderMarkdown(text: string): string {
  const html = marked.parse(text, { async: false }) as string;
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "img", "iframe", "svg", "math"],
    FORBID_ATTR: ["style", "src", "srcset"],
  });
}
