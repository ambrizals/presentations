import { describe, expect, it } from "vitest";
import { slideDiff } from "./slideDiff";

const deck = (...slides: string[]) => `<!doctype html><html><body><div id="stage">${slides.join("\n")}</div></body></html>`;
const s = (id: string, body: string) => `<section class="slide" id="${id}"><h2>${id}</h2><p>${body}</p></section>`;

describe("slideDiff", () => {
  it("reports nothing for identical decks, ignoring whitespace", () => {
    expect(slideDiff(deck(s("a", "x")), deck(s("a", "x")).replace("<p>", "<p>  ").replace("</p>", "  </p>"))).toEqual([]);
  });

  it("finds added, changed and removed slides by id", () => {
    const before = deck(s("a", "1"), s("b", "2"), s("c", "3"));
    const after = deck(s("a", "1"), s("b", "changed"), s("d", "new"));
    expect(slideDiff(before, after)).toEqual([
      { kind: "changed", index: 1, title: "b" },
      { kind: "added", index: 2, title: "d" },
      { kind: "removed", index: 2, title: "c" },
    ]);
  });

  it("matches slides without id by title", () => {
    const plain = (title: string, body: string) => `<section class="slide"><h2>${title}</h2><p>${body}</p></section>`;
    expect(slideDiff(deck(plain("Intro", "a")), deck(plain("Intro", "a"), plain("Extra", "b")))).toEqual([{ kind: "added", index: 1, title: "Extra" }]);
  });

  it("a reordered deck with the same slides is not a change", () => {
    expect(slideDiff(deck(s("a", "1"), s("b", "2")), deck(s("b", "2"), s("a", "1")))).toEqual([]);
  });

  it("never throws on junk input", () => {
    expect(() => slideDiff("", "<<<")).not.toThrow();
  });
});
