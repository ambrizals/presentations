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
    apply: (() => ({ html: null, assets: [], meta: null })) as (args: Record<string, any>) => unknown,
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
    if (cmd === "ai_apply_pending") return h.apply(args);
    if (cmd === "ai_discard_pending") return null;
    if (cmd === "deck_history") return [];
    throw new Error("unexpected " + cmd);
  },
}));
vi.mock("vue", async (orig) => ({ ...(await orig<typeof import("vue")>()), onBeforeUnmount: () => {} }));
vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0) as unknown as number);
vi.stubGlobal("cancelAnimationFrame", (h: number) => clearTimeout(h));

import { useAiChat, visibleText } from "./useAiChat";
import type { ChatItem } from "@/lib/chatTypes";

const user = (text: string, mode = "edit"): ChatItem => ({ id: "u" + text, role: "user", text, mode });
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

describe("visibleText", () => {
  it("shows everything for a mode that cannot change the deck", () => {
    expect(visibleText("Begini:\n```html\n<p>x</p>\n```", false)).toContain("```html");
  });
  it("hides html, file and meta blocks (even half-typed) for a mode that can change the deck", () => {
    expect(visibleText("Siap.\n```html\n<p>", true)).toBe("Siap.");
    expect(visibleText("Siap.\n```file:assets/a.css\nx", true)).toBe("Siap.");
    expect(visibleText("Siap.\n```meta\n{", true)).toBe("Siap.");
    expect(visibleText("Siap.\n```me", true)).toBe("Siap.");
    expect(visibleText("Contoh:\n```text\nx\n```", true)).toContain("```text");
  });
});

describe("modes and review first", () => {
  const held = (extra: Record<string, unknown> = {}): Handler => (_a, ch) => {
    ch.onmessage({ type: "done", explanation: "Saya ubah judulnya.", html: "<html>baru</html>", assets: ["assets/a.css"], meta: null, applied: false, error: null, ...extra });
    return null;
  };

  it("sends the chosen mode id to Rust", async () => {
    const { chat } = setup();
    await chat.send("halo", "hanya-css");
    expect(generated()[0].args.mode).toBe("hanya-css");
  });

  it("holds a review-first reply: nothing is adopted until Apply", async () => {
    h.generate = held();
    const { chat, deck } = setup();
    await chat.send("ganti judul", "edit");
    const item = chat.items.value[chat.items.value.length - 1];
    expect(item.pending).toMatchObject({ html: true, assets: ["assets/a.css"], meta: false, state: "waiting" });
    expect(item.applied).toBeUndefined();
    expect(deck.adoptHtml).not.toHaveBeenCalled();

    h.apply = () => ({ html: "<html>baru</html>", assets: ["assets/a.css"], meta: null });
    await chat.applyPending(item);
    expect(calls.find((c) => c.cmd === "ai_apply_pending")?.args).toMatchObject({ id: "deck", requestId: item.pending!.requestId });
    expect(deck.adoptHtml).toHaveBeenCalledWith("<html>baru</html>");
    expect(item.pending!.state).toBe("applied");
    expect(item.applied).toBe(true);
  });

  it("Reject discards without adopting anything, and a second click does nothing", async () => {
    h.generate = held();
    const { chat, deck } = setup();
    await chat.send("ganti judul", "edit");
    const item = chat.items.value[chat.items.value.length - 1];
    await chat.discardPending(item);
    expect(item.pending!.state).toBe("rejected");
    expect(deck.adoptHtml).not.toHaveBeenCalled();
    await chat.applyPending(item);
    expect(calls.some((c) => c.cmd === "ai_apply_pending")).toBe(false);
  });

  it("marks the change expired when Rust no longer holds it, and shows the error", async () => {
    h.generate = held();
    const { chat, deck } = setup();
    await chat.send("ganti judul", "edit");
    const item = chat.items.value[chat.items.value.length - 1];
    h.apply = () => { throw { code: "ai.no_pending", params: {} }; };
    await chat.applyPending(item);
    expect(item.pending!.state).toBe("expired");
    expect(deck.adoptHtml).not.toHaveBeenCalled();
    expect(chat.items.value[chat.items.value.length - 1].error).toBeTruthy();
  });

  it("an assets-only reply that was applied does not touch the editor html", async () => {
    h.generate = held({ html: null, applied: true });
    const { chat, deck } = setup();
    await chat.send("tambah css", "hanya-css");
    const item = chat.items.value[chat.items.value.length - 1];
    expect(deck.adoptHtml).not.toHaveBeenCalled();
    expect(item.applied).toBe(true);
    expect(item.undoName).toBeUndefined();
    expect(item.pending).toBeUndefined();
  });
});

describe("report", () => {
  const deckHtml = (...slides: string[]) => `<html><body><div id="stage">${slides.join("")}</div></body></html>`;
  const s = (id: string, body: string) => `<section class="slide" id="${id}"><h2>${id}</h2><p>${body}</p></section>`;

  function withHtml(html: string) {
    const thread = ref<any>({ items: [], summary: null, summaryPrev: null });
    const threads = { items: computed(() => thread.value.items as ChatItem[]), thread, touch: vi.fn() } as any;
    const deck = { ensureSaved: vi.fn(async () => true), adoptHtml: vi.fn(), html: { value: html } };
    return { chat: useAiChat(() => "deck", deck, threads), deck };
  }

  it("builds a report with the changed slides and next-step suggestions", async () => {
    const before = deckHtml(s("a", "1"), s("b", "2"));
    const after = deckHtml(s("a", "1"), s("b", "baru"), s("c", "tambahan"));
    h.generate = (_a, ch) => {
      ch.onmessage({ type: "done", explanation: "Aku tambah satu slide.\n\nLangkah berikutnya:\n- Tambah grafik\n- Ganti tema", html: after, assets: ["assets/x.svg"], applied: true, error: null });
      return null;
    };
    const { chat } = withHtml(before);
    await chat.send("tambah slide", "edit");
    const item = chat.items.value[chat.items.value.length - 1];
    expect(item.report).toMatchObject({
      summary: "Aku tambah satu slide.",
      lead: "Langkah berikutnya",
      suggestions: ["Tambah grafik", "Ganti tema"],
      assets: ["assets/x.svg"],
      meta: false,
    });
    expect(item.report!.changes).toEqual([
      { kind: "changed", index: 1, title: "b" },
      { kind: "added", index: 2, title: "c" },
    ]);
    // Teks asli tetap utuh untuk konteks model.
    expect(item.text).toContain("Tambah grafik");
  });

  it("has no report for a plain answer", async () => {
    h.generate = answer("Jawabannya begini.");
    const { chat } = withHtml("<html></html>");
    await chat.send("apa itu slide?", "ask");
    expect(chat.items.value[chat.items.value.length - 1].report).toBeUndefined();
  });

  it("a held reply carries the report too, so the review card can list the slides", async () => {
    const after = deckHtml(s("a", "1"), s("z", "baru"));
    h.generate = (_a, ch) => {
      ch.onmessage({ type: "done", explanation: "Siap.", html: after, assets: [], applied: false, error: null });
      return null;
    };
    const { chat } = withHtml(deckHtml(s("a", "1")));
    await chat.send("tambah", "edit");
    const item = chat.items.value[chat.items.value.length - 1];
    expect(item.pending?.state).toBe("waiting");
    expect(item.report!.changes).toEqual([{ kind: "added", index: 1, title: "z" }]);
  });

  it("reports the writing stage once a fenced block starts streaming", async () => {
    const { chat } = withHtml("<html></html>");
    let seen: string[] = [];
    h.generate = async (_a, ch) => {
      ch.onmessage({ type: "delta", text: "Halo, aku mulai.\n" });
      seen.push(chat.stage.value);
      ch.onmessage({ type: "delta", text: "```html\n<html>" });
      seen.push(chat.stage.value);
      ch.onmessage({ type: "done", explanation: "Halo", html: null, assets: [], error: null });
      return null;
    };
    await chat.send("buat", "edit");
    expect(seen).toEqual(["waiting", "writing"]);
  });
});
