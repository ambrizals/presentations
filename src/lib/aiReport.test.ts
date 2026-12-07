import { describe, expect, it } from "vitest";
import { buildReport, splitReply } from "./aiReport";

describe("splitReply", () => {
  it("splits summary, lead and bullet suggestions", () => {
    const r = splitReply("Aku buat 3 slide tentang ekonomi.\nWarnanya kubuat tenang.\n\nLangkah berikutnya:\n- Tambah grafik\n- Tambah slide kuis\n- Ganti tema");
    expect(r.summary).toBe("Aku buat 3 slide tentang ekonomi.\nWarnanya kubuat tenang.");
    expect(r.lead).toBe("Langkah berikutnya");
    expect(r.suggestions).toEqual(["Tambah grafik", "Tambah slide kuis", "Ganti tema"]);
  });

  it("works without a lead line", () => {
    const r = splitReply("Selesai.\n\n- A\n- B");
    expect(r).toEqual({ summary: "Selesai.", lead: "", suggestions: ["A", "B"] });
  });

  it("accepts other bullet styles", () => {
    expect(splitReply("Ok.\n1. Satu\n2) Dua").suggestions).toEqual(["Satu", "Dua"]);
    expect(splitReply("Ok.\n• Satu\n* Dua").suggestions).toEqual(["Satu", "Dua"]);
  });

  it("falls back to plain text when the format does not match", () => {
    const tooMany = "Ok.\n- 1\n- 2\n- 3\n- 4\n- 5";
    expect(splitReply(tooMany)).toEqual({ summary: tooMany, lead: "", suggestions: [] });
    const long = `Ok.\n- ${"x".repeat(200)}`;
    expect(splitReply(long).suggestions).toEqual([]);
    expect(splitReply("Hanya teks.").suggestions).toEqual([]);
    expect(splitReply("- hanya butir").suggestions).toEqual([]);
  });

  it("keeps bullets that sit in the middle of the text as part of the summary", () => {
    const t = "Ubahan:\n- a\n- b\n\nSemoga cocok!";
    expect(splitReply(t)).toEqual({ summary: t, lead: "", suggestions: [] });
  });
});

describe("buildReport", () => {
  it("combines the parts", () => {
    const r = buildReport("Ok.\n- A", [{ kind: "added", index: 0, title: "T" }], ["assets/x.svg"], false);
    expect(r).toMatchObject({ summary: "Ok.", suggestions: ["A"], assets: ["assets/x.svg"], meta: false });
    expect(r.changes).toHaveLength(1);
  });
});
