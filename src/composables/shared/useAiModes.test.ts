import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ calls: [] as { cmd: string; args: any }[], fail: null as any }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: any) => {
    h.calls.push({ cmd, args });
    if (h.fail) throw h.fail;
    if (cmd === "ai_modes_get") return [{ id: "ask" }, { id: "edit" }, { id: "css", name: "CSS", permissions: { edit_slides: false, write_assets: true, edit_meta: false, review_first: false } }];
    if (cmd === "ai_modes_set") return [{ id: "ask" }, { id: "edit" }, ...args.custom];
    throw new Error("unexpected " + cmd);
  },
}));

import { canChange, useAiModes } from "./useAiModes";

beforeEach(() => {
  h.calls.length = 0;
  h.fail = null;
});

describe("useAiModes", () => {
  it("starts with the built-in modes so the picker works before Rust answers", () => {
    const { modes, permissionsOf } = useAiModes();
    expect(modes.value.map((m) => m.id)).toEqual(["ask", "edit"]);
    expect(canChange(permissionsOf("ask"))).toBe(false);
    expect(canChange(permissionsOf("edit"))).toBe(true);
  });

  it("treats an unknown id like edit", () => {
    expect(canChange(useAiModes().permissionsOf("gone"))).toBe(true);
  });

  it("loads the list from Rust and knows what a custom mode may do", async () => {
    const m = useAiModes();
    await m.load();
    expect(m.modes.value.map((x) => x.id)).toEqual(["ask", "edit", "css"]);
    expect(m.permissionsOf("css").write_assets).toBe(true);
    expect(canChange(m.permissionsOf("css"))).toBe(true);
  });

  it("saves custom modes (never as built in) and keeps the error when Rust refuses", async () => {
    const m = useAiModes();
    const mode = { id: "x", name: "X", description: "", instructions: "", builtin: true, permissions: { edit_slides: true, write_assets: false, edit_meta: false, review_first: false } };
    expect(await m.saveCustom([mode])).toBe(true);
    expect(h.calls[h.calls.length - 1]).toMatchObject({ cmd: "ai_modes_set", args: { custom: [{ id: "x", builtin: false }] } });
    h.fail = { code: "ai.mode_invalid", params: { field: "name" } };
    expect(await m.saveCustom([mode])).toBe(false);
    expect(m.error.value).toBeTruthy();
  });
});
