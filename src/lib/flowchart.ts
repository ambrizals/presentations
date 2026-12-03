/**
 * Flowchart: potongan HTML dan geometri konektor. Murni (tanpa DOM, tanpa i18n), jadi bisa diuji dan dipakai
 * `deckSource.ts` untuk menulis ulang sumber.
 *
 * Bentuk di sumber (statis, tanpa skrip):
 *   <div data-flow style="position: relative; ...">
 *     <svg data-flow-edges ...><g data-from="n1" data-to="n2" ...><path/><polygon/><text/></g></svg>
 *     <div data-node="n1" data-shape="process" style="position: absolute; left; top; width; height ...">Label</div>
 *   </div>
 * Konektor selalu dihitung dari kotak node (`left/top/width/height` inline) oleh `edgeMarkup`.
 */
import { escapeAttr, escapeText } from "./styleProps";

export type FlowShape = "terminal" | "process" | "decision" | "end";
export const FLOW_SHAPES: FlowShape[] = ["terminal", "process", "decision", "end"];

export interface Box { left: number; top: number; width: number; height: number }
export interface FlowEdge { from: string; to: string; label: string; stroke: string }

export const FLOW_AREA = { width: 1640, height: 620 };
export const INK = "#1f2937";
export const NODE_ID_RE = /^n\d{1,4}$/;
export const HEX_RE = /^#[0-9a-f]{3,8}$/i;
export const LABEL_MAX = 80;

export const DEFAULT_SIZE: Record<FlowShape, { width: number; height: number }> = {
  terminal: { width: 220, height: 80 },
  process: { width: 240, height: 100 },
  decision: { width: 260, height: 160 },
  end: { width: 130, height: 130 },
};

export const isFlowShape = (v: unknown): v is FlowShape => FLOW_SHAPES.includes(v as FlowShape);

const round = (n: number) => Math.round(n * 10) / 10;

/** Gaya inline sebuah node. Bentuk dibuat dengan gaya inline agar berjalan di deck mana pun, tanpa CSS tambahan. */
function nodeStyle(shape: FlowShape, left: number, top: number): string {
  const { width, height } = DEFAULT_SIZE[shape];
  const base = [
    "position: absolute", `left: ${round(left)}px`, `top: ${round(top)}px`, `width: ${width}px`, `height: ${height}px`,
    "box-sizing: border-box", "display: flex", "align-items: center", "justify-content: center", "text-align: center",
    "font-size: 26px", `color: ${INK}`,
  ];
  switch (shape) {
    case "terminal":
      return [...base, "background-color: #dcfce7", "padding: 8px 16px", `border: 3px solid ${INK}`, "border-radius: 999px"].join("; ");
    case "process":
      return [...base, "background-color: #ffffff", "padding: 8px 16px", `border: 3px solid ${INK}`, "border-radius: 12px"].join("; ");
    case "decision":
      // clip-path memotong border, jadi belah ketupat hanya punya warna isi.
      return [...base, "background-color: #fde68a", "clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%)", "padding: 8px 56px"].join("; ");
    case "end":
      return [...base, "background-color: #fecaca", `border: 8px solid ${INK}`, "border-radius: 50%", "padding: 8px"].join("; ");
  }
}

export function nodeSnippet(id: string, shape: FlowShape, label: string, left: number, top: number): string {
  return `<div data-node="${id}" data-shape="${shape}" style="${nodeStyle(shape, left, top)}">${escapeText(label)}</div>`;
}

export const EDGES_OPEN =
  `<svg data-flow-edges width="${FLOW_AREA.width}" height="${FLOW_AREA.height}" style="position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none">`;

/** Wadah diagram baru berisi satu node; konektor ditambahkan kemudian oleh `flowSync`. */
export function flowSnippet(node: string): string {
  return `<div data-flow style="position: relative; width: ${FLOW_AREA.width}px; height: ${FLOW_AREA.height}px">\n  ${EDGES_OPEN}</svg>\n  ${node}\n</div>`;
}

/** Posisi awal node ke-`index` dalam wadah: grid longgar agar node baru tidak menumpuk. */
export function slotFor(index: number): { left: number; top: number } {
  return { left: 40 + (index % 4) * 380, top: 40 + Math.floor(index / 4) * 200 };
}

// ------------------------------------------------------------------ konektor

interface Geometry { d: string; head: string; label: { x: number; y: number } }

/** Jalur siku dari tepi node A ke tepi node B, kepala panah (segitiga polygon) di B. */
export function edgeGeometry(a: Box, b: Box): Geometry {
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y;
  const horizontal = Math.abs(dx) / (a.width / 2 + b.width / 2 || 1) >= Math.abs(dy) / (a.height / 2 + b.height / 2 || 1);
  let pts: [number, number][];
  let dir: [number, number];
  if (horizontal) {
    const s = dx >= 0 ? 1 : -1;
    const x1 = ac.x + (s * a.width) / 2, x2 = bc.x - (s * b.width) / 2, xm = (x1 + x2) / 2;
    pts = [[x1, ac.y], [xm, ac.y], [xm, bc.y], [x2, bc.y]];
    dir = [s, 0];
  } else {
    const s = dy >= 0 ? 1 : -1;
    const y1 = ac.y + (s * a.height) / 2, y2 = bc.y - (s * b.height) / 2, ym = (y1 + y2) / 2;
    pts = [[ac.x, y1], [ac.x, ym], [bc.x, ym], [bc.x, y2]];
    dir = [0, s];
  }
  const tip = pts[pts.length - 1];
  const SIZE = 16, HALF = 8;
  const base: [number, number] = [tip[0] - dir[0] * SIZE, tip[1] - dir[1] * SIZE];
  const nx = -dir[1], ny = dir[0];
  const head = [tip, [base[0] + nx * HALF, base[1] + ny * HALF], [base[0] - nx * HALF, base[1] - ny * HALF]]
    .map(([x, y]) => `${round(x)},${round(y)}`).join(" ");
  pts[pts.length - 1] = base;
  // Buang titik ganda berurutan (segmen sepanjang nol).
  const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  const d = clean.map(([x, y], i) => `${i ? "L" : "M"}${round(x)} ${round(y)}`).join(" ");
  // Label di dekat titik keluar, sedikit di samping garis.
  const first = clean[0], second = clean[1] ?? clean[0];
  let ux = Math.sign(second[0] - first[0]), uy = Math.sign(second[1] - first[1]);
  if (!ux && !uy) { ux = dir[0]; uy = dir[1]; }
  const label = { x: round(first[0] + ux * 30 + uy * 18), y: round(first[1] + uy * 30 - ux * 18) };
  return { d, head, label };
}

export function edgeMarkup(e: FlowEdge, a: Box, b: Box): string {
  const g = edgeGeometry(a, b);
  const label = e.label
    ? `<text x="${g.label.x}" y="${g.label.y}" text-anchor="middle" dominant-baseline="middle" font-size="24" fill="${e.stroke}">${escapeText(e.label)}</text>`
    : "";
  const attrs = `data-from="${e.from}" data-to="${e.to}"${e.label ? ` data-label="${escapeAttr(e.label)}"` : ""} data-stroke="${e.stroke}"`;
  return `<g ${attrs}><path d="${g.d}" fill="none" stroke="${e.stroke}" stroke-width="3"/><polygon points="${g.head}" fill="${e.stroke}"/>${label}</g>`;
}
