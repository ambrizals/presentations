import { describe, expect, it } from "vitest";
import { timeAgo } from "./time";

const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const ago = (sec: number, locale = "en") => timeAgo(NOW - sec * 1000, NOW, locale);

describe("timeAgo", () => {
  it("is localized (English)", () => {
    expect(ago(5)).toBe("just now");
    expect(ago(5 * 60)).toMatch(/5 min/);
    expect(ago(3 * 3600)).toMatch(/3 hr/);
    expect(ago(30 * 3600)).toBe("yesterday");
    expect(ago(3 * 86400)).toMatch(/3 days/);
  });

  it("is localized (Indonesian)", () => {
    expect(ago(30 * 3600, "id")).toBe("kemarin");
    expect(ago(5 * 60, "id")).toMatch(/5/);
    expect(ago(5 * 60, "id")).not.toMatch(/min\./);
  });

  it("falls back to a date for older items and never goes negative", () => {
    expect(ago(30 * 86400)).toMatch(/\d/);
    expect(timeAgo(NOW + 99999, NOW, "en")).toBe("just now");
  });
});
