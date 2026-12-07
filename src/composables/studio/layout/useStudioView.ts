import { computed, ref, watch } from "vue";

export type StudioViewId = "design" | "ai";

const KEY = "studio.view";

function readAll(): Record<string, StudioViewId> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

/**
 * Which Studio layout is showing for the open deck: "design" (the editor) or "ai" (chat + large preview).
 * The choice is remembered per deck on this computer; a deck never opened before starts in "design".
 */
export function useStudioView(getId: () => string) {
  const pick = (id: string): StudioViewId => (readAll()[id] === "ai" ? "ai" : "design");
  const view = ref<StudioViewId>(pick(getId()));

  // The component is reused when the user jumps to another deck from the Recent menu.
  watch(getId, (id) => (view.value = pick(id)));

  function set(next: StudioViewId) {
    view.value = next;
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [getId()]: next }));
    } catch {
      /* storage unavailable: the choice just is not remembered */
    }
  }

  return { view, isAi: computed(() => view.value === "ai"), set, toggle: () => set(view.value === "ai" ? "design" : "ai") };
}
