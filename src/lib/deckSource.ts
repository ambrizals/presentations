/**
 * Mesin sumber: membaca struktur deck dan menerapkan perubahan sebagai PATCH pada teks index.html
 * (bukan serialisasi ulang), sehingga format, komentar, dan skrip buatan AI tidak berubah.
 *
 * Alamat elemen = { slide, path }: indeks slide (urutan elemen ber-kelas `slide`) dan indeks
 * anak-elemen dari slide itu. Browser dan parse5 sama-sama memakai algoritma HTML5, jadi pohonnya sama.
 */
import { parse, parseFragment, type DefaultTreeAdapterMap } from "parse5";
import {
  DeckSourceError, escapeAttr, escapeText, validateAttr, validateStyle, validateThemeValue,
} from "./styleProps";
import {
  DEFAULT_SIZE, EDGES_OPEN, HEX_RE, INK, LABEL_MAX, NODE_ID_RE, edgeMarkup, flowSnippet, isFlowShape, nodeSnippet, slotFor,
  type Box, type FlowEdge, type FlowShape,
} from "./flowchart";

type Node = DefaultTreeAdapterMap["node"];
type El = DefaultTreeAdapterMap["element"];
type Doc = DefaultTreeAdapterMap["document"];

export interface Ref { slide: number; path: number[] }
/** `sig`: isi slide tanpa spasi berlebih, hanya untuk membandingkan dua versi deck (lihat `slideDiff.ts`). */
export interface SlideInfo { index: number; id: string | null; title: string; hasMedia: boolean; sig?: string }
export interface ThemeVar { name: string; value: string; kind: "color" | "font" | "other" }

export type Op =
  | { t: "style"; slide: number; path: number[]; style: Record<string, string | null> }
  | { t: "text"; slide: number; path: number[]; html: string }
  | { t: "attr"; slide: number; path: number[]; name: string; value: string | null }
  | { t: "remove"; slide: number; path: number[] }
  | { t: "move"; slide: number; path: number[]; delta: -1 | 1 }
  | { t: "duplicate"; slide: number; path: number[] }
  | { t: "insert"; slide: number; after: number[] | null; html: string }
  | { t: "slide-add"; after: number; html: string }
  | { t: "slide-dup"; index: number }
  | { t: "slide-del"; index: number }
  | { t: "slide-move"; from: number; to: number }
  | { t: "theme"; name: string; value: string }
  /** Flowchart: `flow` = alamat wadah `[data-flow]`; null pada `flowAdd` membuat wadah baru di akhir slide. */
  | { t: "flowAdd"; slide: number; flow: number[] | null; shape: FlowShape; label: string }
  | { t: "flowConnect"; slide: number; flow: number[]; from: string; to: string; label: string; stroke?: string }
  | { t: "flowDisconnect"; slide: number; flow: number[]; from: string; to: string }
  | { t: "flowSync"; slide: number; flow: number[] };

export interface FlowNodeInfo { id: string; shape: string; label: string }
export interface FlowEdgeInfo { from: string; to: string; label: string; stroke: string }
export interface FlowInfo { flow: number[]; node: string | null; nodes: FlowNodeInfo[]; edges: FlowEdgeInfo[] }

export interface OpResult { html: string; selection: Ref | null }

// ------------------------------------------------------------------ pohon

const isEl = (n: Node): n is El => "tagName" in n;
const kids = (e: El): El[] => e.childNodes.filter(isEl);
const hasClass = (e: El, c: string) => (e.attrs.find((a) => a.name === "class")?.value ?? "").split(/\s+/).includes(c);

function parseDoc(html: string): Doc {
  return parse(html, { sourceCodeLocationInfo: true });
}

function walk(n: Node, fn: (e: El) => void) {
  if (isEl(n)) fn(n);
  const children = "childNodes" in n ? n.childNodes : [];
  for (const c of children) walk(c, fn);
}

function slidesOf(doc: Doc): El[] {
  const out: El[] = [];
  walk(doc, (e) => {
    if (hasClass(e, "slide")) out.push(e);
  });
  return out;
}

/** Teks node. `brAsSpace` hanya untuk judul tampilan; pencocokan dengan iframe memakai textContent (tanpa spasi). */
function textOf(n: Node, brAsSpace = false): string {
  if ("value" in n && n.nodeName === "#text") return n.value;
  if (isEl(n)) {
    if (["script", "style"].includes(n.tagName)) return "";
    if (brAsSpace && n.tagName === "br") return " ";
  }
  return "childNodes" in n ? n.childNodes.map((c) => textOf(c, brAsSpace)).join("") : "";
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function loc(e: El) {
  const l = e.sourceCodeLocation;
  if (!l) throw new DeckSourceError("implied", "errors.source.implied");
  return l;
}

function slideAt(doc: Doc, index: number): El {
  const s = slidesOf(doc)[index];
  if (!s) throw new DeckSourceError("not-found", "errors.source.slideNotFound", { n: index + 1 });
  return s;
}

function elAt(doc: Doc, ref: Ref): El {
  let cur = slideAt(doc, ref.slide);
  for (const i of ref.path) {
    const next = kids(cur)[i];
    if (!next) throw new DeckSourceError("script-generated", "errors.source.scriptGenerated");
    cur = next;
  }
  return cur;
}

function pathOf(slide: El, target: El): number[] | null {
  if (slide === target) return [];
  const list = kids(slide);
  for (let i = 0; i < list.length; i++) {
    const sub = pathOf(list[i], target);
    if (sub) return [i, ...sub];
  }
  return null;
}

// ------------------------------------------------------------------ teks

type Edit = { start: number; end: number; text: string };

function splice(html: string, edits: Edit[]): string {
  let out = html;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

const lineStart = (html: string, off: number) => html.lastIndexOf("\n", off - 1) + 1;
function indentAt(html: string, off: number): string {
  const ls = lineStart(html, off);
  return /^[ \t]*/.exec(html.slice(ls))![0];
}

/** Rentang hapus yang ikut membuang baris kosong sisa bila elemen berdiri sendiri di barisnya. */
function tidyRange(html: string, start: number, end: number): [number, number] {
  let b = start;
  while (b > 0 && (html[b - 1] === " " || html[b - 1] === "\t")) b--;
  let f = end;
  while (f < html.length && (html[f] === " " || html[f] === "\t")) f++;
  if ((b === 0 || html[b - 1] === "\n") && (f >= html.length || html[f] === "\n" || html[f] === "\r")) {
    if (html[f] === "\r") f++;
    if (html[f] === "\n") f++;
    return [b, f];
  }
  return [start, end];
}

/** Hapus atribut `id` pada salinan (hindari id ganda). */
const stripIds = (s: string) => s.replace(/(\s)id=("[^"]*"|'[^']*'|[^\s>"']+)/g, "");

// ------------------------------------------------------------------ gaya & atribut

function parseDecls(style: string): [string, string][] {
  const out: [string, string][] = [];
  let cur = "", depth = 0, quote = "";
  const flush = () => {
    const i = cur.indexOf(":");
    if (i > 0) out.push([cur.slice(0, i).trim(), cur.slice(i + 1).trim()]);
    cur = "";
  };
  for (const ch of style) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ";" && depth === 0) {
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return out;
}

function setAttrEdit(html: string, e: El, name: string, value: string | null): Edit {
  const l = loc(e);
  const existing = l.attrs?.[name];
  const hasAttr = e.attrs.some((a) => a.name === name);
  if (value === null) {
    if (!hasAttr || !existing) return { start: 0, end: 0, text: "" };
    let s = existing.startOffset;
    while (s > 0 && /\s/.test(html[s - 1]) && html[s - 1] !== "\n") s--;
    return { start: s, end: existing.endOffset, text: "" };
  }
  const text = value === "" ? name : `${name}="${escapeAttr(value)}"`;
  if (hasAttr && existing) return { start: existing.startOffset, end: existing.endOffset, text };
  const at = l.startOffset + 1 + e.tagName.length;
  return { start: at, end: at, text: ` ${text}` };
}

function applyStyle(html: string, e: El, change: Record<string, string | null>): string {
  const current = parseDecls(e.attrs.find((a) => a.name === "style")?.value ?? "");
  const map = new Map(current);
  for (const [prop, raw] of Object.entries(change)) {
    if (raw === null) map.delete(prop);
    else map.set(prop, validateStyle(prop, raw));
  }
  const value = [...map].map(([k, v]) => `${k}: ${v}`).join("; ");
  const edit = setAttrEdit(html, e, "style", value || null);
  return splice(html, [edit]);
}

// ------------------------------------------------------------------ teks inline

const INLINE = new Set(["b", "strong", "i", "em", "u"]);

/** Sanitasi HTML inline: hanya b/strong/i/em/u/br; elemen lain dilepas (isinya dipertahankan). */
export function sanitizeInline(html: string): string {
  const frag = parseFragment(html);
  const out = (n: Node): string => {
    if (n.nodeName === "#text") return escapeText((n as DefaultTreeAdapterMap["textNode"]).value);
    if (!isEl(n)) return "";
    if (["script", "style", "iframe", "object", "embed"].includes(n.tagName)) return "";
    const inner = n.childNodes.map(out).join("");
    if (n.tagName === "br") return "<br>";
    if (INLINE.has(n.tagName)) return `<${n.tagName}>${inner}</${n.tagName}>`;
    return inner;
  };
  return frag.childNodes.map(out).join("").replace(/(?:<br>)+$/, "");
}

/** Elemen yang isinya hanya teks dan format inline (boleh disunting langsung). */
export function isTextual(e: El): boolean {
  return e.childNodes.every((c) => !isEl(c) || INLINE.has(c.tagName) || c.tagName === "br");
}

// ------------------------------------------------------------------ baca struktur

const COLOR_RE = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\()/i;

export function parseDeck(html: string): { slides: SlideInfo[]; theme: ThemeVar[] } {
  const doc = parseDoc(html);
  const slides = slidesOf(doc).map((s, index): SlideInfo => {
    let title = "";
    let hasMedia = false;
    walk(s, (e) => {
      if (!title && /^h[1-3]$/.test(e.tagName)) title = norm(textOf(e, true));
      if (["img", "video", "audio"].includes(e.tagName)) hasMedia = true;
    });
    if (!title) title = norm(textOf(s, true)).slice(0, 40);
    const l = s.sourceCodeLocation;
    const sig = l ? html.slice(l.startOffset, l.endOffset).replace(/\s+/g, " ").replace(/> /g, ">").replace(/ </g, "<").trim() : undefined;
    return { index, id: s.attrs.find((a) => a.name === "id")?.value ?? null, title, hasMedia, sig };
  });
  const theme: ThemeVar[] = [];
  walk(doc, (e) => {
    if (e.tagName !== "style") return;
    const css = e.childNodes.map((c) => textOf(c)).join("");
    for (const block of css.matchAll(/:root\s*\{([^}]*)\}/g)) {
      for (const d of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)) {
        const [, name, value] = d;
        if (theme.some((t) => t.name === name)) continue;
        const kind = COLOR_RE.test(value) ? "color" : /font|serif|mono|system-ui/i.test(name + value) ? "font" : "other";
        theme.push({ name, value, kind });
      }
    }
  });
  return { slides, theme };
}

/** Jumlah elemen `data-goto` yang menuju slide ini (lewat id atau nomor). */
export function countGotoTo(html: string, index: number): number {
  const doc = parseDoc(html);
  const slide = slidesOf(doc)[index];
  if (!slide) return 0;
  const id = slide.attrs.find((a) => a.name === "id")?.value;
  let n = 0;
  walk(doc, (e) => {
    const g = e.attrs.find((a) => a.name === "data-goto")?.value;
    if (g !== undefined && (g === String(index + 1) || (id && g === id))) n++;
  });
  return n;
}

/** Cocokkan elemen yang dilaporkan iframe dengan sumber; gagal = elemen dibuat skrip. */
export function check(html: string, ref: Ref & { tag: string; text?: string }): void {
  const doc = parseDoc(html);
  const e = elAt(doc, ref);
  if (e.tagName !== ref.tag.toLowerCase()) throw new DeckSourceError("script-generated", "errors.source.mismatchTag");
  if (ref.text !== undefined && isTextual(e) && norm(textOf(e)) !== norm(ref.text)) {
    throw new DeckSourceError("script-generated", "errors.source.mismatchText");
  }
}

// ------------------------------------------------------------------ operasi

/** Baris ke-2 dst pada snippet buatan host diberi indentasi mengikuti posisi sisipnya. */
const reindent = (snippet: string, indent: string) => snippet.replace(/\n/g, `\n${indent}`);

function insertAfterEdit(html: string, e: El, snippet: string, host = false): Edit {
  const end = loc(e).endOffset;
  const indent = indentAt(html, loc(e).startOffset);
  return { start: end, end, text: `\n${indent}${host ? reindent(snippet, indent) : snippet}` };
}

// ------------------------------------------------------------------ flowchart

const attrOf = (e: El, name: string) => e.attrs.find((a) => a.name === name)?.value;
const isFlowEl = (e: El) => attrOf(e, "data-flow") !== undefined;

function flowAt(doc: Doc, slide: number, path: number[]): El {
  const e = elAt(doc, { slide, path });
  if (!isFlowEl(e)) throw new DeckSourceError("invalid", "errors.source.notFlow");
  return e;
}

/** Wadah `[data-flow]` terdekat DI ATAS elemen (bukan dirinya sendiri), sebagai alamat; null bila tidak ada. */
function flowAncestor(doc: Doc, ref: Ref): number[] | null {
  const slide = slideAt(doc, ref.slide);
  let cur: El | null = parentEl(elAt(doc, ref));
  while (cur && cur !== slide) {
    if (isFlowEl(cur)) return pathOf(slide, cur);
    cur = parentEl(cur);
  }
  return null;
}

function parentEl(e: El): El | null {
  const p = e.parentNode as Node | null;
  return p && isEl(p) ? p : null;
}

function boxOf(n: El): Box {
  const decls = new Map(parseDecls(attrOf(n, "style") ?? ""));
  const shape = attrOf(n, "data-shape");
  const def = isFlowShape(shape) ? DEFAULT_SIZE[shape] : { width: 200, height: 80 };
  const px = (k: string, fallback: number) => {
    const v = parseFloat(decls.get(k) ?? "");
    return Number.isFinite(v) ? v : fallback;
  };
  return { left: px("left", 0), top: px("top", 0), width: px("width", def.width), height: px("height", def.height) };
}

function readEdges(svg: El | undefined): FlowEdge[] {
  if (!svg) return [];
  const out: FlowEdge[] = [];
  for (const g of kids(svg)) {
    const from = attrOf(g, "data-from"), to = attrOf(g, "data-to");
    if (g.tagName !== "g" || !from || !to) continue;
    const stroke = attrOf(g, "data-stroke") ?? INK;
    out.push({ from, to, label: attrOf(g, "data-label") ?? "", stroke: HEX_RE.test(stroke) ? stroke : INK });
  }
  return out;
}

function flowParts(flow: El) {
  return {
    svg: kids(flow).find((k) => k.tagName === "svg" && attrOf(k, "data-flow-edges") !== undefined),
    nodes: kids(flow).filter((k) => attrOf(k, "data-node") !== undefined),
  };
}

function freeId(taken: Set<string>): string {
  for (let i = 1; ; i++) if (!taken.has(`n${i}`)) return `n${i}`;
}

/**
 * Samakan konektor dengan posisi node: hitung ulang tiap `<g>`, buang konektor yang ujungnya hilang, dan beri id baru
 * pada node berid ganda (hasil duplikasi). `mutate` memungkinkan operasi hubungkan/putus memakai jalur yang sama.
 */
function syncFlow(html: string, slide: number, path: number[], mutate?: (edges: FlowEdge[], ids: Set<string>) => FlowEdge[]): string {
  const doc = parseDoc(html);
  const flow = flowAt(doc, slide, path);
  const { svg, nodes } = flowParts(flow);
  const edits: Edit[] = [];
  const taken = new Set(nodes.map((n) => attrOf(n, "data-node")!).filter((id) => NODE_ID_RE.test(id)));
  const boxes = new Map<string, Box>();
  for (const n of nodes) {
    let id = attrOf(n, "data-node")!;
    if (!NODE_ID_RE.test(id) || boxes.has(id)) {
      id = freeId(taken);
      taken.add(id);
      edits.push(setAttrEdit(html, n, "data-node", id));
    }
    boxes.set(id, boxOf(n));
  }
  let edges = readEdges(svg);
  if (mutate) edges = mutate(edges, new Set(boxes.keys()));
  edges = edges.filter((e) => e.from !== e.to && boxes.has(e.from) && boxes.has(e.to));

  const markup = edges.map((e) => edgeMarkup(e, boxes.get(e.from)!, boxes.get(e.to)!));
  if (svg) {
    const l = loc(svg);
    if (!l.endTag || !l.startTag) throw new DeckSourceError("unsupported", "errors.source.noCloseTag");
    const ind = indentAt(html, l.startOffset);
    const inner = markup.length ? `\n${ind}  ${markup.join(`\n${ind}  `)}\n${ind}` : "";
    edits.push({ start: l.startTag.endOffset, end: l.endTag.startOffset, text: inner });
  } else {
    const fl = loc(flow);
    if (!fl.startTag) throw new DeckSourceError("implied", "errors.source.implied");
    const ind = indentAt(html, fl.startOffset);
    const inner = markup.length ? `\n${ind}    ${markup.join(`\n${ind}    `)}\n${ind}  ` : "";
    edits.push({ start: fl.startTag.endOffset, end: fl.startTag.endOffset, text: `\n${ind}  ${EDGES_OPEN}${inner}</svg>` });
  }
  return splice(html, edits);
}

/** Struktur diagram untuk Inspector. `ref` boleh wadahnya, node, atau isi node; null bila bukan bagian diagram. */
export function readFlow(html: string, ref: Ref): FlowInfo | null {
  try {
    const doc = parseDoc(html);
    const slide = slideAt(doc, ref.slide);
    const target = elAt(doc, ref);
    let flow: El | null = null;
    let nodeEl: El | null = null;
    let cur: El | null = target;
    while (cur && cur !== slide) {
      if (isFlowEl(cur)) { flow = cur; break; }
      if (attrOf(cur, "data-node") !== undefined) nodeEl = cur;
      cur = parentEl(cur);
    }
    if (!flow) return null;
    const path = pathOf(slide, flow);
    if (!path) return null;
    const { svg, nodes } = flowParts(flow);
    return {
      flow: path,
      node: nodeEl && nodeEl.parentNode === flow ? attrOf(nodeEl, "data-node") ?? null : null,
      nodes: nodes.map((n) => ({ id: attrOf(n, "data-node")!, shape: attrOf(n, "data-shape") ?? "process", label: norm(textOf(n, true)) })),
      edges: readEdges(svg).map((e) => ({ ...e })),
    };
  } catch {
    return null;
  }
}

const GEOMETRY_KEYS = ["left", "top", "width", "height"];

/** Terapkan operasi; perubahan pada isi diagram juga menyelaraskan konektornya. */
export function applyOp(html: string, op: Op): OpResult {
  const result = applyBase(html, op);
  const touchesNode =
    (op.t === "style" && GEOMETRY_KEYS.some((k) => k in op.style)) || op.t === "remove" || op.t === "duplicate" || op.t === "move";
  if (!touchesNode || !("path" in op) || !op.path.length) return result;
  const flow = flowAncestor(parseDoc(html), op);
  return flow ? { ...result, html: syncFlow(result.html, op.slide, flow) } : result;
}

function applyBase(html: string, op: Op): OpResult {
  const doc = parseDoc(html);
  const result = (h: string, selection: Ref | null = null): OpResult => ({ html: h, selection });

  switch (op.t) {
    case "style": {
      const e = elAt(doc, op);
      return result(applyStyle(html, e, op.style), { slide: op.slide, path: op.path });
    }
    case "attr": {
      const e = elAt(doc, op);
      const v = validateAttr(op.name, op.value);
      const edit = setAttrEdit(html, e, op.name, v);
      return result(edit.start === edit.end && !edit.text ? html : splice(html, [edit]), op);
    }
    case "text": {
      const e = elAt(doc, op);
      if (!isTextual(e)) throw new DeckSourceError("not-textual", "errors.source.notTextual");
      const l = loc(e);
      if (!l.endTag && l.startTag?.endOffset === l.endOffset) throw new DeckSourceError("unsupported", "errors.source.noContent");
      const start = l.startTag!.endOffset;
      const end = l.endTag ? l.endTag.startOffset : l.endOffset;
      return result(splice(html, [{ start, end, text: sanitizeInline(op.html) }]), op);
    }
    case "remove": {
      if (op.path.length === 0) throw new DeckSourceError("invalid", "errors.source.useSlideDelete");
      const l = loc(elAt(doc, op));
      const [s, e] = tidyRange(html, l.startOffset, l.endOffset);
      return result(splice(html, [{ start: s, end: e, text: "" }]), null);
    }
    case "move": {
      if (op.path.length === 0) throw new DeckSourceError("invalid", "errors.source.useSlideMove");
      const parentPath = op.path.slice(0, -1);
      const idx = op.path[op.path.length - 1];
      const parent = elAt(doc, { slide: op.slide, path: parentPath });
      const list = kids(parent);
      const j = idx + op.delta;
      if (!list[idx] || !list[j]) return result(html, { slide: op.slide, path: op.path });
      const [a, b] = idx < j ? [list[idx], list[j]] : [list[j], list[idx]];
      const la = loc(a), lb = loc(b);
      const A = html.slice(la.startOffset, la.endOffset);
      const B = html.slice(lb.startOffset, lb.endOffset);
      const between = html.slice(la.endOffset, lb.startOffset);
      const out = splice(html, [{ start: la.startOffset, end: lb.endOffset, text: B + between + A }]);
      return result(out, { slide: op.slide, path: [...parentPath, j] });
    }
    case "duplicate": {
      if (op.path.length === 0) throw new DeckSourceError("invalid", "errors.source.useSlideDuplicate");
      const e = elAt(doc, op);
      const l = loc(e);
      const copy = stripIds(html.slice(l.startOffset, l.endOffset));
      const idx = op.path[op.path.length - 1];
      return result(splice(html, [insertAfterEdit(html, e, copy)]), { slide: op.slide, path: [...op.path.slice(0, -1), idx + 1] });
    }
    case "insert": {
      const slide = slideAt(doc, op.slide);
      if (op.after && op.after.length) {
        const e = elAt(doc, { slide: op.slide, path: op.after });
        const idx = op.after[op.after.length - 1];
        return result(splice(html, [insertAfterEdit(html, e, op.html, true)]), { slide: op.slide, path: [...op.after.slice(0, -1), idx + 1] });
      }
      const l = loc(slide);
      if (!l.endTag) throw new DeckSourceError("unsupported", "errors.source.noCloseTag");
      const at = l.endTag.startOffset;
      const base = indentAt(html, l.startOffset);
      const ls = lineStart(html, at);
      const closeOnOwnLine = html.slice(ls, at).trim() === "";
      const edit: Edit = closeOnOwnLine
        ? { start: ls, end: ls, text: `${base}  ${reindent(op.html, `${base}  `)}\n` }
        : { start: at, end: at, text: `\n${base}  ${reindent(op.html, `${base}  `)}\n${base}` };
      const out = splice(html, [edit]);
      return result(out, { slide: op.slide, path: [kids(slide).length] });
    }
    case "slide-add": {
      const list = slidesOf(doc);
      if (!list.length) throw new DeckSourceError("unsupported", "errors.source.noAnchorSlide");
      if (op.after < 0) {
        const l = loc(list[0]);
        return result(splice(html, [{ start: l.startOffset, end: l.startOffset, text: `${reindent(op.html, indentAt(html, l.startOffset))}\n\n${indentAt(html, l.startOffset)}` }]), { slide: 0, path: [] });
      }
      const ref = list[Math.min(op.after, list.length - 1)];
      const at = Math.min(op.after, list.length - 1) + 1;
      return result(splice(html, [{ ...insertAfterEdit(html, ref, op.html), text: `\n\n${indentAt(html, loc(ref).startOffset)}${reindent(op.html, indentAt(html, loc(ref).startOffset))}` }]), { slide: at, path: [] });
    }
    case "slide-dup": {
      const s = slideAt(doc, op.index);
      const l = loc(s);
      const copy = stripIds(html.slice(l.startOffset, l.endOffset));
      return result(splice(html, [{ ...insertAfterEdit(html, s, copy), text: `\n\n${indentAt(html, l.startOffset)}${copy}` }]), { slide: op.index + 1, path: [] });
    }
    case "slide-del": {
      if (slidesOf(doc).length <= 1) throw new DeckSourceError("invalid", "errors.source.lastSlide");
      const l = loc(slideAt(doc, op.index));
      const [s, e] = tidyRange(html, l.startOffset, l.endOffset);
      return result(splice(html, [{ start: s, end: e, text: "" }]), null);
    }
    case "slide-move": {
      const list = slidesOf(doc);
      if (op.from === op.to || !list[op.from] || op.to < 0 || op.to >= list.length) return result(html, { slide: op.from, path: [] });
      const l = loc(list[op.from]);
      const text = html.slice(l.startOffset, l.endOffset);
      const [rs, re] = tidyRange(html, l.startOffset, l.endOffset);
      const removed = splice(html, [{ start: rs, end: re, text: "" }]);
      const doc2 = parseDoc(removed);
      const rest = slidesOf(doc2);
      if (op.to === 0) {
        const t = loc(rest[0]);
        return result(splice(removed, [{ start: t.startOffset, end: t.startOffset, text: `${text}\n\n${indentAt(removed, t.startOffset)}` }]), { slide: 0, path: [] });
      }
      const ref = rest[op.to - 1];
      const t = loc(ref);
      return result(splice(removed, [{ start: t.endOffset, end: t.endOffset, text: `\n\n${indentAt(removed, t.startOffset)}${text}` }]), { slide: op.to, path: [] });
    }
    case "theme": {
      const value = validateThemeValue(op.name, op.value);
      let done: Edit | null = null;
      walk(doc, (e) => {
        if (done || e.tagName !== "style") return;
        const text = e.childNodes.find((c) => c.nodeName === "#text") as DefaultTreeAdapterMap["textNode"] | undefined;
        const tl = text?.sourceCodeLocation;
        if (!text || !tl) return;
        for (const block of text.value.matchAll(/:root\s*\{([^}]*)\}/g)) {
          const body = block[1];
          const bodyStart = block.index! + block[0].indexOf("{") + 1;
          const re = new RegExp(`(${op.name.replace(/[-]/g, "\\-")}\\s*:\\s*)([^;}]+?)(\\s*(?:;|$))`);
          const m = re.exec(body);
          if (m) {
            const vs = tl.startOffset + bodyStart + m.index + m[1].length;
            done = { start: vs, end: vs + m[2].length, text: value };
            return;
          }
        }
      });
      if (!done) throw new DeckSourceError("not-found", "errors.source.varMissing", { name: op.name });
      return result(splice(html, [done]), null);
    }
    case "flowAdd": {
      if (!isFlowShape(op.shape)) throw new DeckSourceError("invalid", "errors.source.flowShape");
      const label = op.label.slice(0, LABEL_MAX);
      if (op.flow === null) {
        const { left, top } = slotFor(0);
        const made = applyBase(html, { t: "insert", slide: op.slide, after: null, html: flowSnippet(nodeSnippet("n1", op.shape, label, left, top)) });
        const at = made.selection?.path[0] ?? 0;
        return result(made.html, { slide: op.slide, path: [at, 1] });
      }
      const flow = flowAt(doc, op.slide, op.flow);
      const { nodes } = flowParts(flow);
      const taken = new Set(nodes.map((n) => attrOf(n, "data-node")!));
      const { left, top } = slotFor(nodes.length);
      const snippet = nodeSnippet(freeId(taken), op.shape, label, left, top);
      const list = kids(flow);
      const last = list[list.length - 1];
      const edit: Edit = last
        ? insertAfterEdit(html, last, snippet, true)
        : { start: loc(flow).startTag!.endOffset, end: loc(flow).startTag!.endOffset, text: `\n${indentAt(html, loc(flow).startOffset)}  ${snippet}` };
      const next = syncFlow(splice(html, [edit]), op.slide, op.flow);
      return result(next, { slide: op.slide, path: [...op.flow, list.length] });
    }
    case "flowConnect": {
      const stroke = op.stroke ?? INK;
      if (!HEX_RE.test(stroke)) throw new DeckSourceError("invalid", "errors.source.flowColor");
      const label = op.label.trim().slice(0, LABEL_MAX);
      const next = syncFlow(html, op.slide, op.flow, (edges, ids) => {
        if (op.from === op.to || !ids.has(op.from) || !ids.has(op.to)) throw new DeckSourceError("invalid", "errors.source.flowNode");
        const rest = edges.filter((e) => !(e.from === op.from && e.to === op.to));
        return [...rest, { from: op.from, to: op.to, label, stroke }];
      });
      return result(next, flowNodeRef(next, op.slide, op.flow, op.from));
    }
    case "flowDisconnect": {
      const next = syncFlow(html, op.slide, op.flow, (edges) => edges.filter((e) => !(e.from === op.from && e.to === op.to)));
      return result(next, flowNodeRef(next, op.slide, op.flow, op.from));
    }
    case "flowSync":
      return result(syncFlow(html, op.slide, op.flow), null);
  }
}

/** Alamat node berid `id` di dalam wadah; null bila tidak ada. */
function flowNodeRef(html: string, slide: number, flow: number[], id: string): Ref | null {
  const f = flowAt(parseDoc(html), slide, flow);
  const i = kids(f).findIndex((k) => attrOf(k, "data-node") === id);
  return i < 0 ? null : { slide, path: [...flow, i] };
}

export { pathOf, DeckSourceError };
