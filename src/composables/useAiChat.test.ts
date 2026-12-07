import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";

type Handler = (args: Record<string, any>, ch: any) => Promise<unknown> | unknown;

const h = vi.hoisted(() => {
  class FakeChannel {
    onmessage: (ev: any) => void = () => {};
  }
  return {
    FakeChannel,
    calls: [] as { cmd: string; args: Record<string, any> }[],
    generate: (() => null) as (args: Record<string, any>, ch: any) => Promise<unknown> | unknown,
    compact: (() => "ringkasan") as (args: Record<string, any>, ch: any) => Promise<unknown> | unknown,
    channel: null as any,
    release: (() => {}) as () => void,
  };
});
const calls = h.calls;

vi.mock("@tauri-apps/api/core", () => ({
  Channel: h.FakeChannel,
  invoke: async (cmd: string, args: Record<string, any>) => {
    h.calls.push({ cmd, args });
    if (cmd === "ai_generate") { h.channel = args.onEvent; return h.generate(args, args.onEvent); }
    if (cmd === "ai_compact") return h.compact(args, h.channel);
    if (cmd === "ai_cancel") {
      // Seperti Rust: pekerjaan yang dibatalkan menutup channel dengan galat `ai.cancelled`.
      h.channel?.onmessage({ type: "done", explanation: "", html: null, assets: [], error: { code: "ai.cancelled" } });
      h.release(); // `ai_generate` kembali setelah mengirim `done`
      return null;
    }
    if (cmd === "deck_history") return [];
    throw new Error("unexpected " + cmd);
  },
}));
vi.mock("vue", async (orig) => ({ ...(await orig<typeof import("vue")>()), onBeforeUnmount: () => {} }));
vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0) as unknown as number);
vi.stubGlobal("cancelAnimationFrame", (h: number) => clearTimeout(h));

import { useAiChat } from "./useAiChat";
import type { ChatItem } from "../lib/chatTypes";

const user = (text: string, mode: "ask" | "edit" = "edit"): ChatItem => ({ id: "u" + text, role: "user", text, mode });
const bot = (text: string): ChatItem => ({ id: "a" + text, role: "assistant", text });
const tick = () => new Promise((r) => setTimeout(r, 5));

function setup(initial: ChatItem[] = [], upto = 0) {
  const thread = ref<any>({ items: initial, summary: upto ? { text: "s", upto, at: 0, auto: false } : null, summaryPrev: null });
  const threads = { items: computed(() => thread.value.items as ChatItem[]), thread, touch: vi.fn() } as any;
  const deck = { ensureSaved: vi.fn(async () => true), adoptHtml: vi.fn() };
  const chat = useAiChat(() => "deck", deck, threads);
  return { chat, thread, deck };
}
/** Balasan sukses tanpa perubahan file (jawaban/diskusi). */
/** Permintaan yang berjalan sampai `ai_cancel`. */
const hang: Handler = () => new Promise<void>((r) => (h.release = r));
const answer = (text: string): Handler => (_a, ch) => {
  ch.onmessage({ type: "done", explanation: text, html: null, assets: [], error: null });
  return null;
};
const generated = () => calls.filter((c) => c.cmd === "ai_generate");

beforeEach(() => {
  calls.length = 0;
  h.channel = null;
  h.generate = answer("ok");
  h.compact = () => "ringkasan";
});

describe("cancel", () => {
  it("returns the prompt to the draft, drops the user bubble and adds no error item", async () => {
    h.generate = hang; // menggantung sampai dibatalkan
    const { chat } = setup([user("lama"), bot("balasan")]);
    const sending = chat.send("buat judul", "ask");
    await tick();
    expect(chat.busy.value).toBe(true);
    expect(chat.items.value.map((i) => i.text)).toEqual(["lama", "balasan", "buat judul"]);

    await chat.cancel();
    await sending.catch(() => {});
    await tick();

    expect(chat.busy.value).toBe(false);
    expect(chat.items.value.map((i) => i.text)).toEqual(["lama", "balasan"]);
    expect(chat.items.value.some((i) => i.error)).toBe(false);
    expect(chat.draft.value).toMatchObject({ text: "buat judul", mode: "ask" });
  });

  it("gives a new seq for the same prompt cancelled twice", async () => {
    h.generate = hang;
    const { chat } = setup();
    for (let n = 0; n < 2; n++) {
      const p = chat.send("sama");
      await tick();
      await chat.cancel();
      await p.catch(() => {});
      await tick();
    }
    expect(chat.draft.value?.seq).toBe(2);
  });

  it("cancelling during automatic compaction sends nothing and restores the prompt", async () => {
    let release: (v: string) => void = () => {};
    h.compact = () => new Promise<string>((r) => (release = r));
    const big = "x".repeat(100_000);
    const { chat } = setup([user(big), bot(big), user("a"), bot("b"), user("c"), bot("d"), user("e"), bot("f")]);
    const before = chat.items.value.length;
    const sending = chat.send("prompt baru");
    await tick();
    expect(chat.busy.value).toBe(true);
    await chat.cancel(); // belum ada requestId: hanya menandai
    release("ringkasan");
    await sending;

    expect(generated()).toHaveLength(0);
    expect(chat.items.value.filter((i) => i.role === "user" && i.text === "prompt baru")).toHaveLength(0);
    expect(chat.items.value.length).toBe(before);
    expect(chat.draft.value?.text).toBe("prompt baru");
    expect(chat.busy.value).toBe(false);
  });

  it("keeps ordinary failures as an error item with a retry prompt", async () => {
    h.generate = (_a, ch) => {
      ch.onmessage({ type: "done", explanation: "", html: null, assets: [], error: { code: "ai.network" } });
      return null;
    };
    const { chat } = setup();
    await chat.send("halo");
    const last = chat.items.value[chat.items.value.length - 1];
    expect(last.error).toBeTruthy();
    expect(last.retry).toBe("halo");
    expect(chat.items.value[0]).toMatchObject({ role: "user", text: "halo" });
    expect(chat.draft.value).toBeNull();
  });
});

describe("resend", () => {
  it("replaces the last prompt and its reply, without duplicates, and without changing the prompt", async () => {
    const { chat } = setup([user("satu"), bot("jawab satu"), user("dua", "ask"), bot("jawab dua")]);
    expect(chat.resendIndex.value).toBe(2);
    h.generate = answer("jawab baru");
    await chat.resend();

    expect(chat.items.value.map((i) => i.text)).toEqual(["satu", "jawab satu", "dua", "jawab baru"]);
    expect(chat.items.value.filter((i) => i.role === "user")).toHaveLength(2);
    expect(generated()).toHaveLength(1);
    const a = generated()[0].args;
    expect(a.prompt).toBe("dua");
    expect(a.mode).toBe("ask");
    expect(a.history.map((h: any) => h.content)).toEqual(["satu", "jawab satu"]); // balasan lama tidak ikut
  });

  it("works after a failed turn (error reply is replaced too)", async () => {
    h.generate = (_a, ch) => {
      ch.onmessage({ type: "done", explanation: "", html: null, assets: [], error: { code: "ai.network" } });
      return null;
    };
    const { chat } = setup();
    await chat.send("coba");
    expect(chat.items.value).toHaveLength(2);
    h.generate = answer("berhasil");
    await chat.resend();
    expect(chat.items.value.map((i) => i.text)).toEqual(["coba", "berhasil"]);
  });

  it("is refused when nothing was sent, while busy, or when the turn is already summarised", async () => {
    expect(setup().chat.resendIndex.value).toBe(-1);

    const summarised = setup([user("a"), bot("b"), user("c"), bot("d")], 3);
    expect(summarised.chat.resendIndex.value).toBe(-1);
    await summarised.chat.resend();
    expect(generated()).toHaveLength(0);

    h.generate = hang;
    const { chat } = setup([user("x"), bot("y")]);
    const p = chat.send("z");
    await tick();
    expect(chat.resendIndex.value).toBe(-1);
    await chat.cancel();
    await p.catch(() => {});
  });

  it("keeps history untouched when saving first fails", async () => {
    const { chat, deck } = setup([user("a"), bot("b")]);
    deck.ensureSaved.mockResolvedValueOnce(false);
    await chat.resend();
    expect(chat.items.value.map((i) => i.text)).toEqual(["a", "b"]);
    expect(generated()).toHaveLength(0);
  });
});
