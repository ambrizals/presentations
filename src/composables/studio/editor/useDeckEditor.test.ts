import { describe, expect, it } from "vitest";
import { useDeckEditor } from "./useDeckEditor";

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];

const DOC = `<div id="stage">
  <section class="slide" id="a">
    <h1>Judul</h1>
    <p>Teks <b>tebal</b></p>
    <ul><li>satu</li><li>dua</li></ul>
  </section>
  <section class="slide"><h2>Dua</h2></section>
</div>`;

function setup(html = DOC) {
  const state = { html, edits: [] as { reload: boolean; key?: string }[], undo: 0 };
  const deck = {
    html: { get value() { return state.html; }, set value(v: string) { state.html = v; } },
    applyEdit: (next: string, reload: boolean, key?: string) => { state.html = next; state.edits.push({ reload, key }); },
    undo: () => { state.undo++; return true; },
    redo: () => true,
  };
  const posted: Record<string, unknown>[] = [];
  const said: string[] = [];
  // Seperti postMessage sungguhan: pesan harus bisa di-structured-clone (Proxy reaktif Vue akan ditolak).
  const ed = useDeckEditor({ deck, post: (m) => posted.push(structuredClone(m)), say: (m) => said.push(m) });
  const select = (over: Record<string, unknown> = {}) =>
    ed.handleMessage({ type: "edit:select", slide: 0, path: [0], tag: "h1", kind: "text", editable: true, text: "Judul", p: { fontSize: "110px" }, attrs: {}, ...over });
  return { state, ed, posted, said, select };
}

describe("selection", () => {
  it("accepts a valid selection and marks it editable", () => {
    const { ed, select } = setup();
    select();
    expect(ed.selection.value).toMatchObject({ slide: 0, path: [0], tag: "h1", kind: "text", generated: null });
  });

  it("flags script-generated elements (not in source) and refuses to edit them", () => {
    const { ed, select, said, state } = setup();
    select({ path: [9], tag: "div", text: "" });
    expect(ed.selection.value?.generated).toBeTruthy();
    const before = state.html;
    ed.setStyle({ color: "#ff0000" });
    expect(state.html).toBe(before);
    expect(said[0]).toContain("created by a script");
  });

  it("flags elements whose text was changed by a script", () => {
    const { ed, select } = setup();
    select({ text: "Teks lain dari skrip" });
    expect(ed.selection.value?.generated).toBeTruthy();
  });

  it("ignores malformed or spoofed selections", () => {
    const { ed, select } = setup();
    select({ slide: -1 });
    select({ slide: "0" });
    select({ path: "x" });
    select({ path: new Array(40).fill(0) });
    select({ path: [1.5] });
    select({ kind: "script" });
    select({ tag: "x".repeat(50) });
    expect(ed.selection.value).toBeNull();
  });

  it("clears the selection when a new document is loaded", () => {
    const { ed, select } = setup();
    select();
    ed.handleMessage({ type: "edit:ready" });
    expect(ed.selection.value).toBeNull();
  });
});

describe("applying changes", () => {
  it("writes style to the source and applies it live without reloading", () => {
    const { ed, select, state, posted } = setup();
    select();
    ed.setStyle({ color: "#ff0000", "font-size": "96px" });
    expect(state.html).toContain('<h1 style="color: #ff0000; font-size: 96px">Judul</h1>');
    expect(last(state.edits)?.reload).toBe(false);
    expect(last(posted)).toMatchObject({ type: "edit:apply", slide: 0, path: [0], style: { color: "#ff0000" } });
  });

  it("rejects unsafe values without touching the file or the iframe", () => {
    const { ed, select, state, posted, said } = setup();
    select();
    const before = state.html;
    ed.setStyle({ background: "url(https://evil.test/x.png)" });
    ed.setStyle({ position: "fixed" });
    ed.setAttr("onclick", "alert(1)");
    ed.setAttr("src", "https://evil.test/x.png");
    expect(state.html).toBe(before);
    expect(posted.filter((m) => m.type === "edit:apply")).toHaveLength(0);
    expect(said).toHaveLength(4);
  });

  it("uses one undo key per control so slider drags coalesce", () => {
    const { ed, select, state } = setup();
    select();
    ed.setStyle({ "font-size": "50px" });
    ed.setStyle({ "font-size": "52px" });
    ed.setStyle({ color: "#fff" });
    const keys = state.edits.map((e) => e.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("sanitizes text coming back from the iframe", () => {
    const { ed, state } = setup();
    ed.handleMessage({ type: "edit:text", slide: 0, path: [0], html: 'Baru <b>x</b><script>alert(1)</script><img src=x onerror=y>' });
    expect(state.html).toContain("<h1>Baru <b>x</b></h1>");
    expect(state.html).not.toContain("script");
    expect(state.html).not.toContain("onerror");
    ed.handleMessage({ type: "edit:text", slide: 0, path: [0], html: 5 });
    ed.handleMessage({ type: "edit:text", slide: 0, path: [0], html: "x".repeat(30000) });
    expect(state.html).toContain("<h1>Baru <b>x</b></h1>");
  });

  it("refuses to flatten a container through a text message", () => {
    const { ed, state, said } = setup();
    const before = state.html;
    ed.handleMessage({ type: "edit:text", slide: 0, path: [2], html: "diratakan" });
    expect(state.html).toBe(before);
    expect(said.length).toBe(1);
  });

  it("changes theme variables only when they exist", () => {
    const doc = `<style>:root{--accent:#111}</style><section class="slide"><p>x</p></section>`;
    const { ed, state, posted, said } = setup(doc);
    ed.setTheme("--accent", "#ff00aa");
    expect(state.html).toContain("--accent:#ff00aa");
    expect(last(posted)).toMatchObject({ type: "edit:theme", name: "--accent", value: "#ff00aa" });
    ed.setTheme("--nope", "#fff");
    expect(said).toHaveLength(1);
  });
});

describe("messages to the iframe", () => {
  it("are structured-cloneable even though the selection is reactive", () => {
    const { ed, select, posted } = setup();
    select();
    expect(() => ed.setStyle({ color: "#ff0000" })).not.toThrow();
    expect(() => ed.setAttr("data-anim", "zoom")).not.toThrow();
    expect(() => ed.format("bold")).not.toThrow();
    ed.moveEl(1);
    expect(() => ed.handleMessage({ type: "edit:ready" })).not.toThrow();
    expect(posted.map((m) => m.type)).toEqual(["edit:apply", "edit:apply", "edit:format", "edit:prefs", "edit:reselect"]);
    expect(posted[0]).toMatchObject({ slide: 0, path: [0] });
  });
});

describe("structure and shortcuts", () => {
  it("duplicates/moves/removes the selected element and reselects after reload", () => {
    const { ed, select, state, posted } = setup();
    select({ path: [2, 0], tag: "li", kind: "text", text: "satu" });
    ed.moveEl(1);
    expect(state.html).toContain("<li>dua</li><li>satu</li>");
    expect(last(state.edits)?.reload).toBe(true);
    ed.handleMessage({ type: "edit:ready" });
    expect(last(posted)).toEqual({ type: "edit:reselect", slide: 0, path: [2, 1] });
    // hapus
    select({ path: [2, 1], tag: "li", kind: "text", text: "satu" });
    ed.removeEl();
    expect(state.html).not.toContain("satu");
    expect(ed.selection.value).toBeNull();
  });

  it("inserts after the top-level child of the selection or at the end of the slide", () => {
    const { ed, select, state } = setup();
    select({ path: [2, 1], tag: "li", kind: "text", text: "dua" });
    ed.insertEl(0, "<p>baru</p>");
    expect(state.html.indexOf("<p>baru</p>")).toBeGreaterThan(state.html.indexOf("</ul>"));
    ed.insertEl(1, "<p>akhir</p>");
    expect(state.html).toContain("<h2>Dua</h2>");
    expect(state.html.indexOf("<p>akhir</p>")).toBeGreaterThan(state.html.indexOf("<h2>Dua</h2>"));
  });

  it("maps iframe key messages to actions and ignores unknown keys", () => {
    const { ed, select, state } = setup();
    select();
    ed.handleMessage({ type: "edit:key", key: "undo" });
    expect(state.undo).toBe(1);
    ed.handleMessage({ type: "edit:key", key: "rm -rf" });
    ed.handleMessage({ type: "edit:key", key: "delete" });
    expect(state.html).not.toContain("<h1>");
  });

  it("never removes or moves a slide through element actions", () => {
    const { ed, select, state } = setup();
    select({ path: [], tag: "section", kind: "slide", editable: false, text: "" });
    const before = state.html;
    ed.removeEl();
    ed.moveEl(1);
    ed.duplicateEl();
    expect(state.html).toBe(before);
  });
});

describe("free move / resize / rotate (edit:style)", () => {
  const geo = { canMove: true, canResize: true, canRotate: true, left: 0, top: 0, w: 400, h: 100, rotate: 0, extraW: 0, extraH: 0, position: "static", z: null, zMin: 0, zMax: 0, flexParent: false, sized: false, moved: false };
  const style = (ed: ReturnType<typeof setup>["ed"], s: Record<string, unknown>, over: Record<string, unknown> = {}) =>
    ed.handleMessage({ type: "edit:style", slide: 0, path: [0], style: s, ...over });

  it("writes one gesture to the source without reloading, as one edit", () => {
    const { ed, select, state, said } = setup();
    select({ geo });
    style(ed, { position: "relative", left: "24px", top: "-8.5px" });
    expect(state.html).toContain('<h1 style="position: relative; left: 24px; top: -8.5px">');
    expect(state.edits).toHaveLength(1);
    expect(state.edits[0].reload).toBe(false);
    expect(said).toEqual([]);
  });

  it("coalesces arrow nudges only", () => {
    const { ed, select, state } = setup();
    select({ geo });
    style(ed, { left: "1px" }, { nudge: true });
    style(ed, { left: "2px" }, { nudge: true });
    style(ed, { left: "50px" });
    expect(state.edits[0].key).toBe(state.edits[1].key);
    expect(state.edits[0].key).toBeTruthy();
    expect(state.edits[2].key).toBeUndefined();
  });

  it("rejects forbidden properties/values, tells the iframe to revert, and leaves the file alone", () => {
    const { ed, select, state, posted } = setup();
    select({ geo });
    const before = state.html;
    style(ed, { position: "absolute", left: "1px" });
    style(ed, { left: "calc(1px + 1px)" });
    style(ed, { color: "red" });                 // not a geometry key
    style(ed, { left: 5 as unknown as string }); // not a string
    expect(state.html).toBe(before);
    expect(posted.filter((m) => m.type === "edit:revert")).toHaveLength(4);
  });

  it("ignores messages for an element that is not the current selection or have bad addresses", () => {
    const { ed, select, state, posted } = setup();
    select({ geo });
    const before = state.html;
    style(ed, { left: "1px" }, { path: [1] });
    style(ed, { left: "1px" }, { slide: 1 });
    style(ed, { left: "1px" }, { path: "x" });
    style(ed, { left: "1px" }, { slide: -1 });
    ed.handleMessage({ type: "edit:style", slide: 0, path: [0] });
    expect(state.html).toBe(before);
    expect(posted).toEqual([]);
    const none = setup();
    style(none.ed, { left: "1px" });
    expect(none.state.html).toBe(DOC);
  });

  it("reverts and says why for a script-generated element", () => {
    const { ed, select, state, posted, said } = setup();
    select({ geo, tag: "h3" }); // not in the source -> generated
    style(ed, { left: "1px" });
    expect(state.html).toBe(DOC);
    expect(said.length).toBe(1);
    expect(posted).toContainEqual({ type: "edit:revert", slide: 0, path: [0] });
  });

  it("sanitises the geometry reported by the iframe", () => {
    const { ed, select } = setup();
    select({ geo: { ...geo, w: "x", left: 1e12, rotate: 9999, position: { evil: 1 }, canMove: "yes" } });
    expect(ed.selection.value?.geo).toMatchObject({ w: 0, left: 100000, rotate: 360, position: "static", canMove: false });
    select({ geo: null });
    expect(ed.selection.value?.geo).toBeNull();
  });

  it("setGeometry converts outer size to css size, adds position/flex only when needed", () => {
    const { ed, select, state } = setup();
    select({ geo: { ...geo, extraW: 40, extraH: 20, flexParent: true } });
    ed.setGeometry({ left: 10, top: 20, width: 300, height: 120, rotate: 15 });
    expect(state.html).toContain("position: relative; left: 10px; top: 20px; width: 260px; height: 100px; rotate: 15deg; flex: none");
    ed.setGeometry({ rotate: 0 });
    expect(state.html).not.toContain("rotate");
  });

  it("setGeometry does not add position for an already-relative element or size-only changes", () => {
    const a = setup();
    a.select({ geo: { ...geo, position: "relative" } });
    a.ed.setGeometry({ left: 5 });
    expect(a.state.html).not.toContain("position");
    const b = setup();
    b.select({ geo });
    b.ed.setGeometry({ width: 200 });
    expect(b.state.html).toContain('style="width: 200px"');
  });

  it("resets position and size independently", () => {
    const { ed, select, state } = setup('<div id="stage"><section class="slide"><h1 style="color: red; position: relative; left: 3px; top: 4px; rotate: 5deg; z-index: 2; width: 9px; flex: none">Judul</h1></section></div>');
    select({ geo });
    ed.resetPosition();
    expect(state.html).toContain('style="color: red; width: 9px; flex: none"');
    ed.resetSize();
    expect(state.html).toContain('style="color: red"');
  });

  it("layer: front/back/forward/backward use the reported z range", () => {
    const { ed, select, state } = setup();
    select({ geo: { ...geo, z: 2, zMin: -1, zMax: 5 } });
    ed.setLayer("front");
    expect(state.html).toContain("position: relative; z-index: 6");
    ed.setLayer("back");
    expect(state.html).toContain("z-index: -2");
    select({ geo: { ...geo, position: "relative", z: 2, zMin: 0, zMax: 5 } });
    ed.setLayer("forward");
    expect(state.html).toContain("z-index: 3");
    ed.setLayer("backward");
    expect(state.html).toContain("z-index: 1");
  });
});
