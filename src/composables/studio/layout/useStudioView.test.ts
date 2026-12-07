import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { useStudioView } from "./useStudioView";

// Vitest runs in node: a tiny in-memory localStorage.
beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), clear: () => mem.clear() });
});

describe("useStudioView", () => {
  it("starts in design for a deck never opened", () => {
    expect(useStudioView(() => "a").view.value).toBe("design");
  });

  it("remembers the choice per deck", () => {
    const a = useStudioView(() => "a");
    a.set("ai");
    expect(useStudioView(() => "a").view.value).toBe("ai");
    expect(useStudioView(() => "b").view.value).toBe("design");
  });

  it("toggles between the two views", () => {
    const v = useStudioView(() => "a");
    v.toggle();
    expect(v.isAi.value).toBe(true);
    v.toggle();
    expect(v.isAi.value).toBe(false);
  });

  it("follows the deck id when it changes", async () => {
    const id = ref("a");
    const v = useStudioView(() => id.value);
    v.set("ai");
    id.value = "b";
    await nextTick();
    expect(v.view.value).toBe("design");
    id.value = "a";
    await nextTick();
    expect(v.view.value).toBe("ai");
  });

  it("ignores corrupt stored data", () => {
    localStorage.setItem("studio.view", "[1,2");
    expect(useStudioView(() => "a").view.value).toBe("design");
    localStorage.setItem("studio.view", '["ai"]');
    expect(useStudioView(() => "a").view.value).toBe("design");
  });
});
