import { describe, expect, it } from "vitest";
import { DeckSourceError, STYLE_PROPS, validateStyle } from "./styleProps";

const fails = (prop: string, value: string) => {
  try {
    validateStyle(prop, value);
  } catch (e) {
    return e instanceof DeckSourceError ? e.code : "other";
  }
  return null;
};

describe("free-positioning properties", () => {
  it("are on the allowlist", () => {
    for (const p of ["position", "left", "top", "rotate", "z-index", "flex", "width", "height"]) expect(STYLE_PROPS.has(p)).toBe(true);
  });

  it("accept offsets in px (negative too), 0 and auto", () => {
    for (const v of ["0", "12px", "-48px", "-12.5px", "0px", "auto", "9999px", "-9999px"]) {
      expect(validateStyle("left", v)).toBe(v);
      expect(validateStyle("top", v)).toBe(v);
    }
  });

  it("reject offsets in other units, expressions, and absurd distances", () => {
    for (const v of ["12", "5vw", "10vh", "calc(1px + 2px)", "var(--x)", "1e3px", "10000px", "-10000px", "12px 4px", "12 px", "px"]) {
      expect(fails("left", v), v).toBe("invalid");
    }
    expect(fails("top", "99999px")).toBe("invalid");
  });

  it("position is only relative or static (never absolute/fixed/sticky)", () => {
    expect(validateStyle("position", "relative")).toBe("relative");
    expect(validateStyle("position", "static")).toBe("static");
    for (const v of ["absolute", "fixed", "sticky", "Relative ", "relative !important", ""]) {
      if (v.trim() === "relative") continue; // espasi di tepi dipangkas, itu sah
      expect(fails("position", v), v).toBe("invalid");
    }
  });

  it("rotate takes degrees only, within a full turn", () => {
    for (const v of ["0deg", "15deg", "-90deg", "359.5deg", "360deg", "-360deg"]) expect(validateStyle("rotate", v)).toBe(v);
    for (const v of ["1turn", "1rad", "15", "361deg", "-361deg", "x deg", "15deg 3d"]) expect(fails("rotate", v), v).toBe("invalid");
  });

  it("z-index is a small integer or auto", () => {
    for (const v of ["auto", "0", "7", "-3", "9999"]) expect(validateStyle("z-index", v)).toBe(v);
    for (const v of ["10000", "1.5", "1e3", "high", "--1", "calc(1)"]) expect(fails("z-index", v), v).toBe("invalid");
  });

  it("flex is only `none` (so a resized box is not shrunk by a flex parent)", () => {
    expect(validateStyle("flex", "none")).toBe("none");
    expect(validateStyle("overflow", "hidden")).toBe("hidden");
    expect(fails("overflow", "scroll")).toBe("invalid");
    for (const v of ["1", "1 1 0", "0 0 auto", "initial"]) expect(fails("flex", v), v).toBe("invalid");
  });

  it("still rejects things that would escape the layout model or inject", () => {
    expect(fails("transform", "translate(10px, 5px)")).toBe("invalid");
    expect(fails("translate", "10px 5px")).toBe("invalid");
    expect(fails("right", "10px")).toBe("invalid");
    expect(fails("bottom", "10px")).toBe("invalid");
    expect(fails("left", "10px; color: red")).toBe("invalid");
    expect(fails("z-index", "1; position: fixed")).toBe("invalid");
  });
});
