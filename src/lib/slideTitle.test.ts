import { describe, expect, it } from "vitest";
import { i18n } from "../i18n";
import { slideTitle } from "./slideTitle";

describe("slideTitle", () => {
  it("shows the deck's own title, or a localized fallback", () => {
    expect(slideTitle({ index: 0, id: null, title: "Intro", hasMedia: false })).toBe("Intro");
    expect(slideTitle({ index: 2, id: null, title: "", hasMedia: false })).toBe("Slide 3");
    i18n.global.locale.value = "id";
    expect(slideTitle({ index: 2, id: null, title: "", hasMedia: false })).toBe("Slide 3");
    i18n.global.locale.value = "en";
  });
});
