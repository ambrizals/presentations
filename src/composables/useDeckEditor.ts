import { computed, ref } from "vue";
import { applyOp, check, readFlow, type FlowInfo, type Op, type Ref as ElementRef } from "../lib/deckSource";
import { DEFAULT_SIZE, isFlowShape, type FlowShape } from "../lib/flowchart";
import { DeckSourceError } from "../lib/styleProps";
import { t } from "../i18n";
import { errorText } from "../lib/errors";

export type Kind = "text" | "image" | "video" | "audio" | "box" | "button" | "slide";

/** Geometri elemen terpilih, dalam px stage (1920x1080). Dari iframe: hanya untuk tampilan/hitungan, dicuci di sini. */
export interface Geo {
  canMove: boolean; canResize: boolean; canRotate: boolean;
  left: number; top: number; w: number; h: number; rotate: number;
  /** Selisih padding+border yang ditambahkan `width/height` (0 pada border-box). */
  extraW: number; extraH: number;
  position: string; z: number | null; zMin: number; zMax: number;
  flexParent: boolean; sized: boolean; moved: boolean;
}

export interface SelInfo {
  slide: number;
  path: number[];
  tag: string;
  kind: Kind;
  editable: boolean;
  text: string;
  p: Record<string, string>;
  geo: Geo | null;
  attrs: {
    src: string | null; alt: string | null; anim: string | null; delay: string; controls: boolean;
    loop: boolean; muted: boolean; autoplay: boolean; goto: string | null;
  };
  /** Pesan bila elemen tidak ada di sumber (dibuat skrip); null bila bisa diedit. */
  generated: string | null;
}

interface DeckHandle {
  html: { value: string };
  applyEdit: (next: string, reload: boolean, coalesce?: string) => void;
  undo: () => boolean;
  redo: () => boolean;
}

interface Deps {
  deck: DeckHandle;
  /** Kirim perintah ke iframe preview. */
  post: (msg: Record<string, unknown>) => void;
  say: (msg: string) => void;
  /** Cmd/Ctrl+S yang ditekan di dalam preview (iframe tidak meneruskan tombol ke jendela host). */
  onSave?: () => void;
}

const KINDS = ["text", "image", "video", "audio", "box", "button", "slide"];
const isInt = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const isAddr = (m: Record<string, unknown>) =>
  isInt(m.slide, 10000) && Array.isArray(m.path) && m.path.length <= 16 && m.path.every((i) => isInt(i, 100000));
const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

/** Cuci peta string→string dari iframe (nilai tak tepercaya hanya dipakai untuk tampilan). */
function strMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (v && typeof v === "object") {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) if (typeof val === "string" && val.length < 400) out[k] = val;
  }
  return out;
}

const num = (v: unknown, lim = 100000): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
const flag = (v: unknown) => v === true;
function cleanGeo(v: unknown): Geo | null {
  if (!v || typeof v !== "object") return null;
  const g = v as Record<string, unknown>;
  return {
    canMove: flag(g.canMove), canResize: flag(g.canResize), canRotate: flag(g.canRotate),
    left: num(g.left), top: num(g.top), w: num(g.w), h: num(g.h), rotate: num(g.rotate, 360),
    extraW: num(g.extraW), extraH: num(g.extraH), position: str(g.position, 20) ?? "static",
    z: typeof g.z === "number" && Number.isFinite(g.z) ? num(g.z, 9999) : null, zMin: num(g.zMin, 9999), zMax: num(g.zMax, 9999),
    flexParent: flag(g.flexParent), sized: flag(g.sized), moved: flag(g.moved),
  };
}

/** Properti yang boleh dikirim gestur dari iframe (selebihnya ditolak sebelum menyentuh validator). */
const GEO_KEYS = new Set(["position", "left", "top", "width", "height", "rotate", "flex", "font-size", "overflow"]);


/** `postMessage` memakai structured clone yang menolak Proxy reaktif Vue, jadi kirim salinan polos. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function useDeckEditor({ deck, post: rawPost, say, onSave }: Deps) {
  const post = (m: Record<string, unknown>) => rawPost(plain(m));
  const selection = ref<SelInfo | null>(null);
  const editing = ref(false);
  let pending: ElementRef | null = null;
  /** Resize teks menskalakan font-size (bawaan). Dimatikan: teks diubah ukurannya bebas seperti kotak biasa. */
  const store = typeof localStorage === "undefined" ? null : localStorage;
  const textScale = ref(store?.getItem("studio.textScale") !== "off");
  const sendPrefs = () => post({ type: "edit:prefs", textScale: textScale.value });
  function setTextScale(on: boolean) {
    textScale.value = on;
    store?.setItem("studio.textScale", on ? "on" : "off");
    sendPrefs();
  }

  /** Jalankan operasi pada sumber; galat dijelaskan ke pengguna dan file tidak berubah. */
  function runOp(op: Op, reload = true, key?: string) {
    try {
      const r = applyOp(deck.html.value, op);
      deck.applyEdit(r.html, reload, key);
      if (reload) pending = r.selection && r.selection.path.length ? r.selection : null;
      return r;
    } catch (e) {
      say(e instanceof DeckSourceError ? errorText(e) : t("errors.editor.changeFailed", { error: errorText(e) }));
      return null;
    }
  }

  // ---------------------------------------------------------------- pesan dari iframe (tak tepercaya)
  function handleMessage(m: Record<string, unknown>) {
    switch (m.type) {
      case "edit:ready":
        // Dokumen baru dimuat: seleksi lama tidak berlaku lagi.
        selection.value = null;
        editing.value = false;
        sendPrefs();
        if (pending) {
          post({ type: "edit:reselect", slide: pending.slide, path: pending.path });
          pending = null;
        }
        return;
      case "edit:select": {
        if (m.none) {
          selection.value = null;
          return;
        }
        const tag = str(m.tag, 20);
        if (!isAddr(m) || !tag || typeof m.kind !== "string" || !KINDS.includes(m.kind)) return;
        const text = str(m.text, 2100) ?? "";
        const a = (m.attrs ?? {}) as Record<string, unknown>;
        let generated: string | null = null;
        try {
          check(deck.html.value, {
            slide: m.slide as number, path: m.path as number[], tag,
            text: m.editable === true && text.length < 2000 ? text : undefined,
          });
        } catch (e) {
          generated = errorText(e);
        }
        selection.value = {
          slide: m.slide as number, path: m.path as number[], tag, kind: m.kind as Kind,
          editable: m.editable === true, text, p: strMap(m.p), geo: cleanGeo(m.geo), generated,
          attrs: {
            src: str(a.src, 300), alt: str(a.alt, 300), anim: str(a.anim, 30), delay: str(a.delay, 20) ?? "",
            controls: a.controls === true, loop: a.loop === true, muted: a.muted === true,
            autoplay: a.autoplay === true, goto: str(a.goto, 80),
          },
        };
        return;
      }
      case "edit:style": {
        // Gestur geser/ubah ukuran/putar/panah dari iframe. Elemen sudah berubah di iframe; di sini divalidasi
        // dan ditulis ke sumber. Bila ditolak, iframe disuruh mengembalikan tampilannya.
        const raw = m.style;
        const revert = () => post({ type: "edit:revert", slide: m.slide, path: m.path });
        const s = selection.value;
        if (!isAddr(m) || !s || s.slide !== m.slide || s.path.join(".") !== (m.path as number[]).join(".") || !raw || typeof raw !== "object") return;
        const style: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (!GEO_KEYS.has(k) || (v !== null && typeof v !== "string")) return revert();
          style[k] = v as string | null;
        }
        if (!Object.keys(style).length) return;
        // Panah diagram sudah ikut bergerak langsung di iframe (flow-geom.js); sumber ditulis ulang oleh applyOp (flowSync).
        if (!usable() || !runOp({ t: "style", slide: s.slide, path: s.path, style }, false, m.nudge === true ? `geo:${s.slide}:${s.path.join(".")}` : undefined)) revert();
        return;
      }
      case "edit:connect": {
        // Tarik dari titik hubung ke node lain. Keduanya harus node dalam diagram yang sama; id dibaca dari sumber,
        // bukan dari iframe.
        const to = m.to as Record<string, unknown> | null;
        if (!isAddr(m.from as Record<string, unknown> ?? {}) || !to || typeof to !== "object" || !isAddr(to) || !usable()) return;
        const a = m.from as ElementRef, b = to as unknown as ElementRef;
        const fa = readFlow(deck.html.value, a), fb = readFlow(deck.html.value, b);
        if (!fa?.node || !fb?.node || a.slide !== b.slide || fa.flow.join(".") !== fb.flow.join(".") || fa.node === fb.node) return;
        runOp({ t: "flowConnect", slide: a.slide, flow: fa.flow, from: fa.node, to: fb.node, label: "" });
        return;
      }
      case "edit:editing":
        editing.value = m.on === true;
        return;
      case "edit:text": {
        const html = str(m.html, 20000);
        if (!isAddr(m) || html === null) return;
        runOp({ t: "text", slide: m.slide as number, path: m.path as number[], html }, false);
        return;
      }
      case "edit:key":
        if (m.key === "undo") undo();
        else if (m.key === "redo") redo();
        else if (m.key === "duplicate") duplicateEl();
        else if (m.key === "delete") removeEl();
        else if (m.key === "save") onSave?.();
        return;
    }
  }

  // ---------------------------------------------------------------- aksi dari inspector
  function usable(): SelInfo | null {
    const s = selection.value;
    if (!s) return null;
    if (s.generated) {
      say(t("errors.editor.generated", { reason: s.generated }));
      return null;
    }
    return s;
  }

  /** Informasi diagram untuk elemen terpilih (null bila bukan bagian diagram). */
  const flow = computed<FlowInfo | null>(() => {
    const s = selection.value;
    return s && !s.generated ? readFlow(deck.html.value, s) : null;
  });

  function setStyle(style: Record<string, string | null>, key?: string) {
    const s = usable();
    if (!s) return;
    const k = key ?? Object.keys(style).join(",");
    if (runOp({ t: "style", slide: s.slide, path: s.path, style }, false, `${s.slide}:${s.path.join(".")}:${k}`)) {
      post({ type: "edit:apply", slide: s.slide, path: s.path, style });
    }
  }

  /** `value` null = hapus atribut; '' = atribut boolean. */
  function setAttr(name: string, value: string | null) {
    const s = usable();
    if (!s) return;
    if (runOp({ t: "attr", slide: s.slide, path: s.path, name, value }, false, `${s.slide}:${s.path.join(".")}:${name}`)) {
      post({ type: "edit:apply", slide: s.slide, path: s.path, attrs: { [name]: value } });
    }
  }

  function setTheme(name: string, value: string) {
    if (runOp({ t: "theme", name, value }, false, `theme:${name}`)) post({ type: "edit:theme", name, value });
  }

  function format(cmd: "bold" | "italic" | "underline") {
    post({ type: "edit:format", cmd });
  }

  const px = (n: number) => `${Math.round(n * 100) / 100}px`;

  /** Isi kolom X/Y/W/H/Rotasi di Inspector. Lebar/tinggi = ukuran luar; padding/border dikurangi di sini. */
  function setGeometry(v: { left?: number; top?: number; width?: number; height?: number; rotate?: number }) {
    const s = usable();
    if (!s || !s.geo) return;
    const g = s.geo;
    const style: Record<string, string | null> = {};
    const rotates = v.rotate !== undefined && Math.abs(v.rotate) >= 0.05;
    if (g.position === "static" && (v.left !== undefined || v.top !== undefined || rotates)) style.position = "relative";
    if (v.left !== undefined) style.left = px(v.left);
    if (v.top !== undefined) style.top = px(v.top);
    if (v.width !== undefined) style.width = px(Math.max(0, v.width - g.extraW));
    if (v.height !== undefined) style.height = px(Math.max(0, v.height - g.extraH));
    if (v.rotate !== undefined) style.rotate = Math.abs(v.rotate) < 0.05 ? null : `${Math.round(v.rotate * 10) / 10}deg`;
    if ((style.width !== undefined || style.height !== undefined) && g.flexParent) style.flex = "none";
    if (Object.keys(style).length) setStyle(style);
  }
  function resetPosition() {
    // Node diagram selalu `absolute` dengan left/top; hanya lapisan yang boleh dikembalikan.
    if (flow.value?.node) setStyle({ "z-index": null }, "reset-position");
    else setStyle({ left: null, top: null, rotate: null, "z-index": null, position: null }, "reset-position");
  }
  function resetSize() {
    const node = flow.value?.nodes.find((n) => n.id === flow.value?.node);
    if (node) {
      const size = DEFAULT_SIZE[isFlowShape(node.shape) ? node.shape : "process"];
      setStyle({ width: px(size.width), height: px(size.height) }, "reset-size");
    } else setStyle({ width: null, height: null, flex: null, overflow: null }, "reset-size");
  }
  /** Lapisan lewat z-index; elemen `static` diberi `position: relative` agar z-index berlaku. */
  function setLayer(to: "front" | "forward" | "backward" | "back") {
    const s = usable();
    if (!s || !s.geo) return;
    const g = s.geo;
    const z = g.z ?? 0;
    const next = to === "front" ? g.zMax + 1 : to === "back" ? g.zMin - 1 : to === "forward" ? z + 1 : z - 1;
    const style: Record<string, string | null> = {};
    if (g.position === "static") style.position = "relative";
    style["z-index"] = String(Math.max(-9999, Math.min(9999, next)));
    setStyle(style, "layer");
  }

  function moveEl(delta: -1 | 1) {
    const s = usable();
    if (s && s.path.length) runOp({ t: "move", slide: s.slide, path: s.path, delta });
  }
  function duplicateEl() {
    const s = usable();
    if (s && s.path.length) runOp({ t: "duplicate", slide: s.slide, path: s.path });
  }
  function removeEl() {
    const s = usable();
    if (!s || !s.path.length) return;
    if (runOp({ t: "remove", slide: s.slide, path: s.path })) selection.value = null;
  }

  /** Sisipkan elemen setelah elemen terpilih (di slide yang sama) atau di akhir slide. */
  function insertEl(slide: number, html: string) {
    const s = selection.value && !selection.value.generated && selection.value.slide === slide ? selection.value : null;
    const after = s && s.path.length ? s.path.slice(0, 1) : null; // sisipkan sebagai anak langsung slide
    runOp({ t: "insert", slide, after, html });
  }

  /** Tambah bentuk diagram: ke diagram terpilih, atau buat diagram baru di akhir slide. */
  function addFlowNode(slide: number, shape: FlowShape, label: string) {
    const s = selection.value && !selection.value.generated && selection.value.slide === slide ? selection.value : null;
    const target = s ? readFlow(deck.html.value, s) : null;
    runOp({ t: "flowAdd", slide, flow: target ? target.flow : null, shape, label });
  }
  function connectFlow(from: string, to: string, label: string) {
    const f = flow.value, s = selection.value;
    if (f && s) runOp({ t: "flowConnect", slide: s.slide, flow: f.flow, from, to, label });
  }
  function disconnectFlow(from: string, to: string) {
    const f = flow.value, s = selection.value;
    if (f && s) runOp({ t: "flowDisconnect", slide: s.slide, flow: f.flow, from, to });
  }

  function undo() {
    if (!deck.undo()) say(t("errors.editor.nothingToUndo"));
  }
  function redo() {
    if (!deck.redo()) say(t("errors.editor.nothingToRedo"));
  }

  function clear() {
    selection.value = null;
    post({ type: "edit:blur" });
  }

  return { selection, flow, editing, textScale, setTextScale, handleMessage, runOp, setStyle, setGeometry, resetPosition, resetSize, setLayer, setAttr, setTheme, format, moveEl, duplicateEl, removeEl, insertEl, addFlowNode, connectFlow, disconnectFlow, undo, redo, clear };
}
