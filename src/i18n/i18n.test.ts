import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, LANGUAGES, detectLocale, isLocale } from "./locales";

describe("detectLocale", () => {
  it("maps Indonesian system languages to id and everything else to English", () => {
    for (const tag of ["id", "id-ID", "ID-id", "in"]) expect(detectLocale(tag)).toBe("id");
    for (const tag of ["en", "en-US", "fr-FR", "de", "zh-CN", "ja", "pt-BR", "", undefined, null]) expect(detectLocale(tag as string)).toBe("en");
    expect(detectLocale("identity")).toBe("en"); // bukan kode id
    expect(DEFAULT_LOCALE).toBe("en");
  });

  it("only accepts registered locale codes", () => {
    expect(isLocale("en") && isLocale("id")).toBe(true);
    for (const bad of ["", "fr", "EN", null, undefined, 3]) expect(isLocale(bad)).toBe(false);
    expect(LANGUAGES.map((l) => l.code)).toEqual(["en", "id"]);
  });
});
