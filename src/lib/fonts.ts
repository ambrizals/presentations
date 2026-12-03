/** Font family kurasi (label ditampilkan lewat `fonts.<id>` di i18n): semuanya font sistem (macOS/Windows), jadi presentasi tetap offline. */
export interface FontPreset {
  id: string;
  stack: string;
}

export const FONT_PRESETS: FontPreset[] = [
  { id: "sans", stack: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
  { id: "humanist", stack: '"Trebuchet MS", "Gill Sans", Verdana, sans-serif' },
  { id: "serif", stack: 'Georgia, "Times New Roman", serif' },
  { id: "mono", stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
  { id: "round", stack: '"Chalkboard SE", "Comic Sans MS", "Marker Felt", "Trebuchet MS", sans-serif' },
  { id: "hand", stack: '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive' },
  { id: "display", stack: 'Impact, "Arial Black", "Helvetica Neue", sans-serif' },
];

const first = (stack: string) => stack.split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase();

/** Cocokkan font hasil getComputedStyle dengan preset (lewat nama font pertama). */
export function matchFont(computed: string): FontPreset | null {
  const f = first(computed);
  return FONT_PRESETS.find((p) => first(p.stack) === f) ?? null;
}
