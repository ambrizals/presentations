import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { invoke } from "@tauri-apps/api/core";

interface Options {
  id: () => string;
  /** true: state disimpan ke disk (Viewer). false: hanya di memori (Studio). */
  persist: boolean;
  onExit?: () => void;
  onSlide?: (hash: string) => void;
  /** Pesan `edit:*` dari editor visual (hanya mode edit). Isinya belum divalidasi. */
  onEdit?: (msg: Record<string, unknown>) => void;
}

/** Jembatan postMessage antara host dan iframe presentasi (state, Esc, posisi slide). */
export function usePresentationBridge(frame: Ref<HTMLIFrameElement | null>, opts: Options) {
  const mem: Record<string, unknown> = {};

  async function onMessage(e: MessageEvent) {
    const win = frame.value?.contentWindow;
    // Hanya terima pesan dari iframe presentasi kita.
    if (!win || e.source !== win || !e.data) return;
    const msg = e.data as { type?: string; key?: unknown; value?: unknown; hash?: unknown };
    try {
      if (msg.type === "exit") opts.onExit?.();
      else if (msg.type === "slide" && typeof msg.hash === "string") opts.onSlide?.(msg.hash);
      else if (typeof msg.type === "string" && msg.type.startsWith("edit:")) opts.onEdit?.(msg as Record<string, unknown>);
      else if (msg.type === "state:load") {
        const state = opts.persist ? await invoke("state_load", { id: opts.id() }) : { ...mem };
        win.postMessage({ type: "state:loaded", state }, "*");
      } else if (msg.type === "state:set" && typeof msg.key === "string") {
        if (opts.persist) await invoke("state_set", { id: opts.id(), key: msg.key, value: msg.value ?? null });
        else mem[msg.key] = msg.value ?? null;
      }
    } catch (err) {
      console.error("state bridge:", err);
    }
  }

  onMounted(() => window.addEventListener("message", onMessage));
  onBeforeUnmount(() => window.removeEventListener("message", onMessage));
}
