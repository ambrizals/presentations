import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { edgeGeometry, type Box } from "@/lib/flowchart";

const src = readFileSync(new URL("../src-tauri/src/preview/assets/flow-geom.js", import.meta.url), "utf8");
const F = new Function(`${src}; return DeckFlow;`)() as { edge: (a: Box, b: Box) => ReturnType<typeof edgeGeometry> };

const box = (left: number, top: number, width = 240, height = 100): Box => ({ left, top, width, height });

describe("DeckFlow.edge (live preview) matches edgeGeometry (source)", () => {
  const cases: [string, Box, Box][] = [
    ["right", box(40, 40), box(500, 40)],
    ["left", box(700, 300), box(40, 320)],
    ["down", box(40, 40), box(60, 400)],
    ["up", box(40, 500, 130, 130), box(300, 20, 260, 160)],
    ["diagonal", box(40, 40), box(600, 380, 220, 80)],
    ["overlap", box(40, 40), box(100, 60)],
    ["same centre", box(40, 40), box(40, 40)],
    ["fractional", box(40.25, 40.5), box(500.75, 77.3, 131.4, 99.9)],
  ];
  for (const [name, a, b] of cases) {
    it(name, () => expect(F.edge(a, b)).toEqual(edgeGeometry(a, b)));
  }
});
