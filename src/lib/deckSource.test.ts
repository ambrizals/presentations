import { describe, expect, it } from "vitest";
import { applyOp, check, countGotoTo, parseDeck, readFlow, sanitizeInline } from "./deckSource";
import { DeckSourceError, validateAttr, validateStyle } from "./styleProps";

const DOC = `<!doctype html>
<html>
<head>
<style>
  :root { --bg: #0f172a; --accent: #38bdf8; --font: system-ui, "Segoe UI", sans-serif; --gap: 8px; }
  h1 { color: red; }
</style>
</head>
<body>
<div id="stage">
  <section class="slide" id="awal">
    <h1 data-anim="fade-up" style="--delay:.2s">Judul <b>Besar</b></h1>
    <p class="muted">Sub</p>
  </section>

  <section class="slide">
    <h2>Poin</h2>
    <ul>
      <li>satu</li>
      <li>dua</li>
    </ul>
    <button class="btn" data-goto="awal">Ulang</button>
  </section>

  <section class="slide" id="akhir"><h2>Selesai</h2><img src="assets/a.png"></section>
  <div id="progress"></div>
</div>
</body>
</html>
`;

const ref = (slide: number, ...path: number[]) => ({ slide, path });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as DeckSourceError).code;
  }
  return null;
};

describe("parseDeck", () => {
  it("lists slides with ids, titles and media", () => {
    const { slides } = parseDeck(DOC);
    expect(slides.map((s) => s.title)).toEqual(["Judul Besar", "Poin", "Selesai"]);
    expect(slides.map((s) => s.id)).toEqual(["awal", null, "akhir"]);
    expect(slides.map((s) => s.hasMedia)).toEqual([false, false, true]);
  });

  it("separates words at <br> in titles but still matches the iframe text exactly", () => {
    const doc = `<section class="slide"><h1>Belajar<br>Variabel!</h1></section>`;
    expect(parseDeck(doc).slides[0].title).toBe("Belajar Variabel!");
    expect(() => check(doc, { slide: 0, path: [0], tag: "h1", text: "BelajarVariabel!" })).not.toThrow();
  });

  it("detects theme variables and their kind", () => {
    const { theme } = parseDeck(DOC);
    expect(theme.find((t) => t.name === "--accent")).toMatchObject({ kind: "color", value: "#38bdf8" });
    expect(theme.find((t) => t.name === "--font")?.kind).toBe("font");
    expect(theme.find((t) => t.name === "--gap")?.kind).toBe("other");
  });

  it("uses the first text for untitled slides and leaves empty slides untitled (the UI shows \"Slide N\")", () => {
    const { slides } = parseDeck(`<div class="slide"></div><div class="slide"><p>Halo dunia</p></div>`);
    expect(slides.map((s) => s.title)).toEqual(["", "Halo dunia"]);
  });
});

describe("style ops", () => {
  it("merges into existing style and keeps custom properties", () => {
    const { html } = applyOp(DOC, { t: "style", ...ref(0, 0), style: { color: "#ff0000", "font-size": "96px" } });
    expect(html).toContain('style="--delay: .2s; color: #ff0000; font-size: 96px"');
    // sisa dokumen tidak berubah
    expect(html.replace(/ style="[^"]*"/, "")).toBe(DOC.replace(/ style="[^"]*"/, ""));
  });

  it("adds a style attribute when missing and removes it when emptied", () => {
    const a = applyOp(DOC, { t: "style", ...ref(0, 1), style: { "text-align": "center" } }).html;
    expect(a).toContain('<p style="text-align: center" class="muted">Sub</p>');
    const b = applyOp(a, { t: "style", ...ref(0, 1), style: { "text-align": null } }).html;
    expect(b).toBe(DOC);
  });

  it("can style the slide itself (empty path)", () => {
    const { html } = applyOp(DOC, { t: "style", slide: 1, path: [], style: { "background-color": "#fff" } });
    expect(html).toContain('<section style="background-color: #fff" class="slide">');
  });

  it("rejects dangerous or unknown values", () => {
    const bad = (style: Record<string, string>) => code(() => applyOp(DOC, { t: "style", ...ref(0, 0), style }));
    expect(bad({ color: "url(javascript:alert(1))" })).toBe("invalid");
    expect(bad({ background: "url(x.png)" })).toBe("invalid");
    expect(bad({ position: "fixed" })).toBe("invalid");
    expect(bad({ "font-size": "9px; color: red" })).toBe("invalid");
    expect(bad({ "font-family": "a} body{display:none" })).toBe("invalid");
    expect(bad({ width: "expression(1)" })).toBe("invalid");
  });

  it("writes a whole move/resize/rotate gesture as one op, keeping order and other declarations", () => {
    const r = applyOp(DOC, {
      t: "style", ...ref(0, 0),
      style: { position: "relative", left: "-24px", top: "16.5px", width: "640px", height: "120px", rotate: "-8deg", "z-index": "3", flex: "none" },
    }).html;
    expect(r).toContain("--delay: .2s");
    expect(r).toMatch(/style="--delay: \.2s; position: relative; left: -24px; top: 16\.5px; width: 640px; height: 120px; rotate: -8deg; z-index: 3; flex: none/);
    // a second gesture updates in place without duplicating declarations
    const again = applyOp(r, { t: "style", ...ref(0, 0), style: { left: "-30px", top: "20px" } }).html;
    expect(again.match(/left:/g)).toHaveLength(1);
    expect(again).toContain("left: -30px; top: 20px");
    // reset: null removes only what was asked
    const cleared = applyOp(again, { t: "style", ...ref(0, 0), style: { left: null, top: null, rotate: null, "z-index": null, position: null } }).html;
    expect(cleared).not.toMatch(/left:|top:|rotate:|z-index:|position:/);
    expect(cleared).toContain("width: 640px");
  });

  it("is atomic: one bad property in a gesture leaves the file untouched", () => {
    expect(code(() => applyOp(DOC, { t: "style", ...ref(0, 0), style: { left: "10px", top: "calc(1px)" } }))).toBe("invalid");
    expect(code(() => applyOp(DOC, { t: "style", ...ref(0, 0), style: { left: "10px", position: "absolute" } }))).toBe("invalid");
  });

  it("accepts gradients, font stacks and --delay", () => {
    expect(validateStyle("background", "linear-gradient(135deg, #fff, #000)")).toContain("linear-gradient");
    expect(validateStyle("font-family", '"Chalkboard SE", "Comic Sans MS", sans-serif')).toContain("Chalkboard");
    expect(validateStyle("--delay", ".3s")).toBe(".3s");
  });
});

describe("attr ops", () => {
  it("sets, replaces and removes attributes", () => {
    const a = applyOp(DOC, { t: "attr", ...ref(2, 1), name: "src", value: "assets/b.png" }).html;
    expect(a).toContain('<img src="assets/b.png">');
    const b = applyOp(DOC, { t: "attr", ...ref(0, 0), name: "data-anim", value: null }).html;
    expect(b).toContain('<h1 style="--delay:.2s">');
    const c = applyOp(DOC, { t: "attr", ...ref(2, 1), name: "controls", value: "" }).html;
    expect(c).toContain("<img controls src=");
  });

  it("enforces the allowlist", () => {
    const t = (name: string, value: string | null) => code(() => validateAttr(name, value));
    expect(t("onclick", "alert(1)")).toBe("invalid");
    expect(t("src", "https://evil.test/x.png")).toBe("invalid");
    expect(t("src", "assets/../../etc/passwd")).toBe("invalid");
    expect(t("src", "/etc/passwd")).toBe("invalid");
    expect(t("data-anim", "spin")).toBe("invalid");
    expect(t("controls", "yes")).toBe("invalid");
    expect(validateAttr("src", "assets/foto 1.png")).toBe("assets/foto 1.png");
  });
});

describe("text ops", () => {
  it("replaces inner content with sanitized inline HTML", () => {
    const { html } = applyOp(DOC, { t: "text", ...ref(0, 0), html: 'Baru <b>tebal</b> <script>x()</script><span onclick="y()">s</span> & <i>m</i>' });
    expect(html).toContain('>Baru <b>tebal</b> s &amp; <i>m</i></h1>');
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("script>x");
  });

  it("refuses to flatten elements that contain other elements", () => {
    expect(code(() => applyOp(DOC, { t: "text", ...ref(1, 1), html: "x" }))).toBe("not-textual");
  });

  it("sanitizeInline unwraps unknown tags and trims trailing breaks", () => {
    expect(sanitizeInline("a<div>b</div><br><br>")).toBe("ab");
    expect(sanitizeInline("<u>x</u>")).toBe("<u>x</u>");
  });
});

describe("structure ops", () => {
  it("removes an element and its whole line", () => {
    const { html } = applyOp(DOC, { t: "remove", ...ref(1, 1, 0) });
    expect(html).not.toContain("satu");
    expect(html).toContain("<ul>\n      <li>dua</li>\n    </ul>");
  });

  it("moves siblings and reports the new path", () => {
    const r = applyOp(DOC, { t: "move", ...ref(1, 1, 0), delta: 1 });
    expect(r.html).toContain("<li>dua</li>\n      <li>satu</li>");
    expect(r.selection).toEqual(ref(1, 1, 1));
    // di tepi: tidak berubah
    expect(applyOp(DOC, { t: "move", ...ref(1, 1, 0), delta: -1 }).html).toBe(DOC);
  });

  it("duplicates after the element without duplicating ids", () => {
    const r = applyOp(DOC, { t: "duplicate", ...ref(1, 1, 0) });
    expect(r.html).toContain("<li>satu</li>\n      <li>satu</li>");
    expect(r.selection).toEqual(ref(1, 1, 1));
  });

  it("inserts after a given element or at the end of a slide", () => {
    const a = applyOp(DOC, { t: "insert", slide: 1, after: [0], html: "<p>baru</p>" });
    expect(a.html).toContain("<h2>Poin</h2>\n    <p>baru</p>\n    <ul>");
    expect(a.selection).toEqual(ref(1, 1));
    const b = applyOp(DOC, { t: "insert", slide: 0, after: null, html: "<p>akhir</p>" });
    expect(b.html).toContain('<p class="muted">Sub</p>\n    <p>akhir</p>\n  </section>');
    expect(b.selection).toEqual(ref(0, 2));
    // slide dengan tag penutup sebaris
    const c = applyOp(DOC, { t: "insert", slide: 2, after: null, html: "<p>x</p>" });
    expect(parseDeck(c.html).slides).toHaveLength(3);
    expect(c.html).toContain("<p>x</p>");
  });
});

describe("slide ops", () => {
  const titles = (h: string) => parseDeck(h).slides.map((s) => s.title);

  it("adds a slide after and before", () => {
    const snippet = '<section class="slide"><h2>Baru</h2></section>';
    expect(titles(applyOp(DOC, { t: "slide-add", after: 0, html: snippet }).html)).toEqual(["Judul Besar", "Baru", "Poin", "Selesai"]);
    expect(titles(applyOp(DOC, { t: "slide-add", after: -1, html: snippet }).html)).toEqual(["Baru", "Judul Besar", "Poin", "Selesai"]);
    expect(titles(applyOp(DOC, { t: "slide-add", after: 99, html: snippet }).html)).toEqual(["Judul Besar", "Poin", "Selesai", "Baru"]);
  });

  it("duplicates a slide and strips ids to avoid collisions", () => {
    const r = applyOp(DOC, { t: "slide-dup", index: 0 });
    expect(titles(r.html)).toEqual(["Judul Besar", "Judul Besar", "Poin", "Selesai"]);
    expect(r.html.match(/id="awal"/g)).toHaveLength(1);
    expect(r.selection).toEqual(ref(1));
  });

  it("deletes a slide but never the last one", () => {
    expect(titles(applyOp(DOC, { t: "slide-del", index: 1 }).html)).toEqual(["Judul Besar", "Selesai"]);
    expect(code(() => applyOp(`<div class="slide"></div>`, { t: "slide-del", index: 0 }))).toBe("invalid");
  });

  it("reorders slides in both directions", () => {
    expect(titles(applyOp(DOC, { t: "slide-move", from: 0, to: 2 }).html)).toEqual(["Poin", "Selesai", "Judul Besar"]);
    expect(titles(applyOp(DOC, { t: "slide-move", from: 2, to: 0 }).html)).toEqual(["Selesai", "Judul Besar", "Poin"]);
    expect(titles(applyOp(DOC, { t: "slide-move", from: 1, to: 0 }).html)).toEqual(["Poin", "Judul Besar", "Selesai"]);
    expect(applyOp(DOC, { t: "slide-move", from: 1, to: 1 }).html).toBe(DOC);
  });

  it("re-indents multi-line host snippets to the insertion point", () => {
    const snippet = '<section class="slide">\n  <h2>Baru</h2>\n</section>';
    const html = applyOp(DOC, { t: "slide-add", after: 0, html: snippet }).html;
    expect(html).toContain('  </section>\n\n  <section class="slide">\n    <h2>Baru</h2>\n  </section>\n\n  <section class="slide">\n    <h2>Poin</h2>');
    const el = applyOp(DOC, { t: "insert", slide: 1, after: [0], html: "<div>\n  <p>x</p>\n</div>" }).html;
    expect(el).toContain("    <h2>Poin</h2>\n    <div>\n      <p>x</p>\n    </div>\n    <ul>");
    const end = applyOp(DOC, { t: "insert", slide: 0, after: null, html: "<div>\n  <p>y</p>\n</div>" }).html;
    expect(end).toContain("    <div>\n      <p>y</p>\n    </div>\n  </section>");
  });

  it("counts data-goto references by id or number", () => {
    expect(countGotoTo(DOC, 0)).toBe(1);
    expect(countGotoTo(DOC, 1)).toBe(0);
    expect(countGotoTo(`<div class="slide" id="x"></div><div class="slide"></div><button data-goto="2"></button><i data-goto="x"></i>`, 1)).toBe(1);
  });
});

describe("theme ops", () => {
  it("changes an existing variable in :root only", () => {
    const { html } = applyOp(DOC, { t: "theme", name: "--accent", value: "#ff00aa" });
    expect(html).toContain("--accent: #ff00aa;");
    expect(html).toContain("--bg: #0f172a;");
    expect(html).toContain("h1 { color: red; }");
  });

  it("changes the last variable even without a trailing semicolon", () => {
    const doc = `<style>:root{--a:#111;--b:#222}</style><div class="slide"></div>`;
    expect(applyOp(doc, { t: "theme", name: "--b", value: "#333" }).html).toContain("--a:#111;--b:#333}");
  });

  it("rejects unknown or unsafe variables", () => {
    expect(code(() => applyOp(DOC, { t: "theme", name: "--nope", value: "#fff" }))).toBe("not-found");
    expect(code(() => applyOp(DOC, { t: "theme", name: "--accent", value: "red; } body { display:none" }))).toBe("invalid");
    expect(code(() => applyOp(DOC, { t: "theme", name: "accent", value: "#fff" }))).toBe("invalid");
  });
});

describe("addressing", () => {
  it("flags elements that are not in the source (script-generated)", () => {
    expect(code(() => applyOp(DOC, { t: "style", ...ref(0, 9), style: { color: "red" } }))).toBe("script-generated");
    expect(code(() => applyOp(DOC, { t: "style", ...ref(7, 0), style: { color: "red" } }))).toBe("not-found");
  });

  it("verifies tag and text reported by the iframe", () => {
    expect(() => check(DOC, { ...ref(1, 0), tag: "H2", text: "Poin" })).not.toThrow();
    expect(code(() => check(DOC, { ...ref(1, 0), tag: "p" }))).toBe("script-generated");
    expect(code(() => check(DOC, { ...ref(1, 0), tag: "h2", text: "Lain" }))).toBe("script-generated");
  });

  it("handles implied elements and messy markup", () => {
    const messy = `<table class="slide"><tr><td>a<td>b</table><ul class="slide"><li>x<li>y</ul>`;
    const r = applyOp(messy, { t: "style", slide: 1, path: [1], style: { color: "#f00" } });
    expect(r.html).toContain('<li style="color: #f00">y');
    expect(parseDeck(messy).slides).toHaveLength(2);
    // elemen tbody implisit tidak punya posisi sumber
    expect(code(() => applyOp(messy, { t: "style", slide: 0, path: [0], style: { color: "#f00" } }))).toBe("implied");
  });

  it("round-trips entities and quotes in attributes", () => {
    const doc = `<div class="slide"><img alt='a "q" &amp; b' src="assets/a.png"></div>`;
    const r = applyOp(doc, { t: "attr", slide: 0, path: [0], name: "alt", value: 'x "y" & z' });
    expect(r.html).toContain('alt="x &quot;y&quot; &amp; z"');
  });
});

describe("flowchart ops", () => {
  const SLIDE = `<!doctype html><html><body><div id="stage">\n  <section class="slide">\n    <h2>Alur</h2>\n  </section>\n</div></body></html>\n`;
  const add = (html: string, flow: number[] | null, shape: "terminal" | "process" | "decision" | "end", label = "X") =>
    applyOp(html, { t: "flowAdd", slide: 0, flow, shape, label });

  function build() {
    const a = add(SLIDE, null, "terminal", "Mulai");
    const b = add(a.html, [1], "decision", "Cek?");
    return add(b.html, [1], "end", "Selesai");
  }

  it("creates a flow with one node and selects the node", () => {
    const r = add(SLIDE, null, "terminal", "Mulai <b>");
    expect(r.html).toContain("data-flow");
    expect(r.html).toContain('data-node="n1"');
    expect(r.html).toContain("Mulai &lt;b&gt;");
    expect(r.selection).toEqual({ slide: 0, path: [1, 1] });
    expect(() => check(r.html, { ...r.selection!, tag: "div", text: "Mulai <b>" })).not.toThrow();
  });

  it("adds nodes with fresh ids to an existing flow", () => {
    const r = build();
    expect(r.html).toContain('data-node="n2"');
    expect(r.html).toContain('data-node="n3"');
    expect(r.selection).toEqual({ slide: 0, path: [1, 3] });
  });

  it("connects, relabels and disconnects", () => {
    let html = build().html;
    html = applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n1", to: "n2", label: "" }).html;
    html = applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n2", to: "n3", label: "Ya" }).html;
    expect(html).toMatch(/<g data-from="n1" data-to="n2"/);
    expect(html).toContain('data-label="Ya"');
    expect(html).not.toContain("url(");
    const again = applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n2", to: "n3", label: "Tidak" }).html;
    expect(again.match(/data-from="n2"/g)).toHaveLength(1);
    expect(again).toContain('data-label="Tidak"');
    const info = readFlow(again, { slide: 0, path: [1, 2] })!;
    expect(info.node).toBe("n2");
    expect(info.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["n1>n2", "n2>n3"]);
    const cut = applyOp(again, { t: "flowDisconnect", slide: 0, flow: [1], from: "n1", to: "n2" }).html;
    expect(readFlow(cut, { slide: 0, path: [1] })!.edges).toHaveLength(1);
  });

  it("rejects bad connections and colours", () => {
    const html = build().html;
    expect(code(() => applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n1", to: "n1", label: "" }))).toBe("invalid");
    expect(code(() => applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n1", to: "n9", label: "" }))).toBe("invalid");
    expect(code(() => applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n1", to: "n2", label: "", stroke: "red;x" }))).toBe("invalid");
    expect(code(() => applyOp(html, { t: "flowAdd", slide: 0, flow: [0], shape: "process", label: "" }))).toBe("invalid");
  });

  it("re-routes edges when a node moves and drops edges of removed nodes", () => {
    let html = build().html;
    html = applyOp(html, { t: "flowConnect", slide: 0, flow: [1], from: "n1", to: "n2", label: "" }).html;
    const before = /<path d="([^"]+)"/.exec(html)![1];
    const moved = applyOp(html, { t: "style", slide: 0, path: [1, 2], style: { left: "900px", top: "400px" } }).html;
    expect(/<path d="([^"]+)"/.exec(moved)![1]).not.toBe(before);
    const gone = applyOp(moved, { t: "remove", slide: 0, path: [1, 2] }).html;
    expect(gone).not.toContain("data-from=");
  });

  it("gives a duplicated node a new id", () => {
    const html = build().html;
    const r = applyOp(html, { t: "duplicate", slide: 0, path: [1, 1] });
    const ids = [...r.html.matchAll(/data-node="(n\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(4);
  });

  it("leaves non-flow geometry edits alone", () => {
    const r = applyOp(DOC, { t: "style", slide: 0, path: [0], style: { left: "5px", position: "relative" } });
    expect(r.html).not.toContain("data-flow");
  });
});
