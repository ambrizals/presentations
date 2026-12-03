import { ref } from "vue";
import { applyOp, check, type Op, type Ref as ElementRef } from "../lib/deckSource";
import { DeckSourceError } from "../lib/styleProps";
import { t } from "../i18n";
import { errorText } from "../lib/errors";

export type Kind = "text" | "image" | "video" | "audio" | "box" | "button" | "slide";

export interface SelInfo {
  slide: number;
  path: number[];
  tag: string;
  kind: Kind;
  editable: boolean;
  text: string;
  p: Record<string, string>;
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

/** `postMessage` memakai structured clone yang menolak Proxy reaktif Vue, jadi kirim salinan polos. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function useDeckEditor({ deck, post: rawPost, say, onSave }: Deps) {
  const post = (m: Record<string, unknown>) => rawPost(plain(m));
  const selection = ref<SelInfo | null>(null);
  const editing = ref(false);
  let pending: ElementRef | null = null;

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
          editable: m.editable === true, text, p: strMap(m.p), generated,
          attrs: {
            src: str(a.src, 300), alt: str(a.alt, 300), anim: str(a.anim, 30), delay: str(a.delay, 20) ?? "",
            controls: a.controls === true, loop: a.loop === true, muted: a.muted === true,
            autoplay: a.autoplay === true, goto: str(a.goto, 80),
          },
        };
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

  return { selection, editing, handleMessage, runOp, setStyle, setAttr, setTheme, format, moveEl, duplicateEl, removeEl, insertEl, undo, redo, clear };
}
