import { ref } from "vue";

export type SettingsTab = "general" | "ai" | "modes";

// State modul-level: modal dibuka dari title bar, pintasan, atau banner di panel chat.
const open = ref(false);
const tab = ref<SettingsTab>("general");

export function useSettingsModal() {
  return {
    open,
    tab,
    openSettings(t: SettingsTab = "general") {
      tab.value = t;
      open.value = true;
    },
    closeSettings() {
      open.value = false;
    },
  };
}
