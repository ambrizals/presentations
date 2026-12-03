import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "../i18n";
import { errorText } from "./errors";
import { DeckSourceError } from "./styleProps";

afterEach(() => (i18n.global.locale.value = "en"));

describe("errorText", () => {
  it("translates coded errors from Rust (shape: { code, params })", () => {
    expect(errorText({ code: "deck.not_found", params: {} })).toBe("Presentation not found.");
    expect(errorText({ code: "media.too_large", params: { max_mb: "50" } })).toBe("The file is too large (maximum 50 MB).");
    i18n.global.locale.value = "id";
    expect(errorText({ code: "deck.not_found", params: {} })).toBe("Presentasi tidak ditemukan.");
    expect(errorText({ code: "media.too_large", params: { max_mb: "50" } })).toBe("Berkas terlalu besar (maksimal 50 MB).");
  });

  it("appends the raw provider/system detail through {suffix}, and omits it when empty", () => {
    expect(errorText({ code: "ai.http_auth", params: { status: "401", detail: "invalid x-api-key" } })).toBe(
      "The API key was rejected. Check the key in Settings (HTTP 401): invalid x-api-key",
    );
    expect(errorText({ code: "ai.http_rate_limit", params: { status: "429", detail: "" } })).toBe(
      "Too many requests or the quota is used up. Try again later (HTTP 429)",
    );
    i18n.global.locale.value = "id";
    expect(errorText({ code: "io.write_failed", params: { detail: "disk full" } })).toBe("Gagal menulis file: disk full");
  });

  it("does not interpret vue-i18n syntax inside provider details", () => {
    const detail = "{weird} @:link | pipe {0}";
    expect(errorText({ code: "ai.provider_error", params: { detail } })).toContain(detail);
  });

  it("falls back for unknown codes instead of showing a raw key", () => {
    expect(errorText({ code: "nope.nothing", params: {} })).toBe("Something went wrong (nope.nothing).");
  });

  it("translates editor/source errors by their message key", () => {
    const e = new DeckSourceError("not-found", "errors.source.slideNotFound", { n: 3 });
    expect(errorText(e)).toBe("Slide 3 was not found.");
    i18n.global.locale.value = "id";
    expect(errorText(e)).toBe("Slide 3 tidak ditemukan.");
  });

  it("passes plain strings and Error messages through", () => {
    expect(errorText("boom")).toBe("boom");
    expect(errorText(new Error("kaput"))).toBe("kaput");
    expect(errorText(42)).toBe("42");
  });
});
