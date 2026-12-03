import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock berupa fungsi biasa (bukan vi.fn): vi.fn melacak hasil dengan menempelkan .then pada nilai
// kembalian, sehingga penolakan yang sengaja kita uji dilaporkan sebagai kesalahan tak tertangani.
let impl: (...a: unknown[]) => unknown = () => true;
const calls: unknown[][] = [];
vi.mock("@tauri-apps/plugin-dialog", () => ({
  ask: (...a: unknown[]) => {
    calls.push(a);
    return impl(...a);
  },
}));

import { confirmAction } from "./dialog";

beforeEach(() => {
  impl = () => true;
  calls.length = 0;
});

describe("confirmAction", () => {
  it("waits for the user's answer and returns it", async () => {
    let answer!: (v: boolean) => void;
    impl = () => new Promise<boolean>((r) => (answer = r));
    let settled = false;
    const p = confirmAction("Hapus?").then((v) => ((settled = true), v));
    await Promise.resolve();
    expect(settled).toBe(false); // belum dijawab = belum lanjut
    answer(true);
    expect(await p).toBe(true);
  });

  it("returns false when the user cancels", async () => {
    impl = async () => false;
    expect(await confirmAction("Hapus?")).toBe(false);
  });

  it("fails safe: if the dialog cannot open, the action is NOT confirmed", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    impl = async () => {
      throw new Error("dialog tidak tersedia");
    };
    expect(await confirmAction("Hapus?")).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("never treats a non-boolean result as consent", async () => {
    impl = async () => undefined;
    expect(await confirmAction("Hapus?")).toBe(false);
    impl = async () => "true";
    expect(await confirmAction("Hapus?")).toBe(false);
    impl = async () => 1;
    expect(await confirmAction("Hapus?")).toBe(false);
    impl = async () => true;
    expect(await confirmAction("Hapus?")).toBe(true);
  });

  it("uses a warning dialog with localized default labels and honours overrides", async () => {
    await confirmAction("Yakin?");
    expect(calls[calls.length - 1]).toEqual(["Yakin?", { title: "Confirm", kind: "warning", okLabel: "Delete", cancelLabel: "Cancel" }]);
    await confirmAction("Reset?", { title: "Reset data", okLabel: "Reset" });
    expect(calls[calls.length - 1]).toEqual(["Reset?", { title: "Reset data", kind: "warning", okLabel: "Reset", cancelLabel: "Cancel" }]);
  });
});
