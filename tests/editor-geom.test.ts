import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync(new URL("../src-tauri/src/preview/assets/editor-geom.js", import.meta.url), "utf8");
const G = new Function(`${src}; return DeckGeom;`)() as any;
const near = (a: number, b: number, d = 0.02) => expect(Math.abs(a - b)).toBeLessThanOrEqual(d);

describe("DeckGeom.resize", () => {
  const box = { w: 400, h: 200, rotate: 0 };

  it("grows from the SE corner with the NW corner fixed", () => {
    const r = G.resize("se", box, { dx: 50, dy: 30 });
    expect(r).toEqual({ w: 450, h: 230, dLeft: 0, dTop: 0 }); // unrotated: the layout box grows in place
  });

  it("grows from the NW corner with the SE corner fixed (left/top follow)", () => {
    const r = G.resize("nw", box, { dx: -50, dy: -30 });
    expect(r).toEqual({ w: 450, h: 230, dLeft: -50, dTop: -30 });
  });

  it("edge handles change one side only", () => {
    expect(G.resize("e", box, { dx: 40, dy: 99 })).toMatchObject({ w: 440, h: 200 });
    expect(G.resize("s", box, { dx: 99, dy: -20 })).toMatchObject({ w: 400, h: 180 });
    expect(G.resize("w", box, { dx: 40, dy: 0 })).toMatchObject({ w: 360, dLeft: 40 });
  });

  it("locks the aspect ratio on corners and edges", () => {
    const c = G.resize("se", box, { dx: 100, dy: 0 }, { lock: true });
    near(c.w / c.h, 2);
    expect(c.w).toBe(500);
    const e = G.resize("e", box, { dx: 100, dy: 0 }, { lock: true });
    expect(e).toMatchObject({ w: 500, h: 250 });
    const s = G.resize("s", box, { dx: 0, dy: 50 }, { lock: true });
    expect(s).toMatchObject({ w: 500, h: 250 });
  });

  it("never goes below the minimum, keeping the ratio when locked", () => {
    expect(G.resize("se", box, { dx: -999, dy: -999 }, { min: 10 })).toMatchObject({ w: 10, h: 10 });
    const l = G.resize("se", box, { dx: -999, dy: -999 }, { min: 10, lock: true });
    near(l.w / l.h, 2);
    expect(Math.min(l.w, l.h)).toBeGreaterThanOrEqual(10);
  });

  it("keeps the opposite corner fixed on screen when rotated 90°", () => {
    // 90° clockwise: the box's local +x points down the screen. Dragging SE by screen (0, +50) grows width.
    const r = G.resize("se", { w: 400, h: 200, rotate: 90 }, { dx: 0, dy: 50 });
    expect(r.w).toBe(450);
    expect(r.h).toBe(200);
    // NW corner on screen before: centre + R90(-200,-100) ; after: (centre + d) + R90(-225,-100) — must be equal.
    const before = G.rot(-200, -100, 90);
    const after = G.rot(-225, -100, 90);
    near(before.x, after.x + r.dLeft + (r.w - 400) / 2);
    near(before.y, after.y + r.dTop + (r.h - 200) / 2);
  });

  it("anchor stays put for every handle and angle", () => {
    for (const h of G.HANDLES) {
      for (const angle of [0, 30, 90, 137, -45, 180]) {
        const s = { w: 300, h: 180, rotate: angle };
        const d = { dx: 37, dy: -21 };
        const r = G.resize(h, s, d);
        const dir: Record<string, number[]> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], w: [-1, 0], e: [1, 0], sw: [-1, 1], s: [0, 1], se: [1, 1] };
        const [hx, hy] = dir[h];
        const a0 = G.rot(-hx * s.w / 2, -hy * s.h / 2, angle);
        const a1 = G.rot(-hx * r.w / 2, -hy * r.h / 2, angle);
        near(a0.x, a1.x + r.dLeft + (r.w - s.w) / 2, 0.05);
        near(a0.y, a1.y + r.dTop + (r.h - s.h) / 2, 0.05);
      }
    }
  });

  it("ignores an unknown handle", () => {
    expect(G.resize("zz", box, { dx: 5, dy: 5 })).toEqual({ w: 400, h: 200, dLeft: 0, dTop: 0 });
  });
});

describe("DeckGeom.rotation", () => {
  it("straight above the centre is 0°, right is 90°, below is 180°, left is -90°", () => {
    expect(G.rotation(100, 100, 100, 0)).toBe(0);
    expect(G.rotation(100, 100, 200, 100)).toBe(90);
    expect(G.rotation(100, 100, 100, 200)).toBe(180);
    expect(G.rotation(100, 100, 0, 100)).toBe(-90);
  });
  it("snaps to steps", () => {
    expect(G.rotation(0, 0, 100, -90, 15)).toBe(45);
    expect(G.rotation(0, 0, 100, -100, 15)).toBe(45);
    expect(G.rotation(0, 0, 100, -10, 15)).toBe(90);
  });
});

describe("DeckGeom.cssSize", () => {
  it("passes the outer size for border-box and subtracts padding+border for content-box", () => {
    expect(G.cssSize({ w: 300, h: 100 }, true, { w: 40, h: 20 })).toEqual({ width: 300, height: 100 });
    expect(G.cssSize({ w: 300, h: 100 }, false, { w: 40, h: 20 })).toEqual({ width: 260, height: 80 });
    expect(G.cssSize({ w: 10, h: 10 }, false, { w: 40, h: 20 })).toEqual({ width: 0, height: 0 });
  });
});

describe("DeckGeom.snap", () => {
  const slide = { x: 0, y: 0, w: 1920, h: 1080 };
  it("snaps the centre to the slide centre within the threshold", () => {
    const r = G.snap({ x: 800, y: 400, w: 300, h: 100 }, [slide], 8);
    // centre x = 950, slide centre 960 → +10 (outside 8) ; centre y = 450, slide 540 → none
    expect(r).toEqual({ dx: 0, dy: 0, guides: { x: [], y: [] } });
    const r2 = G.snap({ x: 812, y: 490, w: 300, h: 100 }, [slide], 8);
    expect(r2.dx).toBe(-2);
    expect(r2.dy).toBe(0);
    expect(r2.guides.x).toContain(960);
    expect(r2.guides.y).toContain(540);
  });
  it("snaps edges to other elements and picks the nearest candidate", () => {
    const other = { x: 500, y: 300, w: 200, h: 100 };
    const r = G.snap({ x: 703, y: 302, w: 100, h: 50 }, [other], 6);
    expect(r.dx).toBe(-3); // left edge to other's right edge (700)
    expect(r.dy).toBe(-2); // top edges
    expect(r.guides.x).toContain(700);
    expect(r.guides.y).toContain(300);
  });
  it("does nothing when everything is far", () => {
    expect(G.snap({ x: 100, y: 100, w: 50, h: 50 }, [{ x: 900, y: 900, w: 10, h: 10 }], 6)).toEqual({ dx: 0, dy: 0, guides: { x: [], y: [] } });
  });
});

describe("DeckGeom.px", () => {
  it("parses px, falls back otherwise", () => {
    expect(G.px("12.5px")).toBe(12.5);
    expect(G.px("auto", 7)).toBe(7);
    expect(G.px("", 0)).toBe(0);
  });
});
