import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "@/lib/errors";
import type { AiMode, Permissions } from "@/lib/chatTypes";

/** Cermin mode bawaan di Rust (`ai/domain/modes.rs`); dipakai sebelum daftar dari Rust tiba. */
const BUILTIN: AiMode[] = [
  { id: "ask", name: "Ask", description: "", instructions: "", builtin: true, permissions: { edit_slides: false, write_assets: false, edit_meta: false, review_first: false } },
  { id: "edit", name: "Edit", description: "", instructions: "", builtin: true, permissions: { edit_slides: true, write_assets: true, edit_meta: false, review_first: false } },
];

export const MAX_CUSTOM_MODES = 12;
export const LIMITS = { name: 40, description: 160, instructions: 2000 } as const;

export const canChange = (p: Permissions) => p.edit_slides || p.write_assets || p.edit_meta;

// State modul-level: modal pengaturan dan panel chat selalu melihat daftar yang sama.
const modes = ref<AiMode[]>(BUILTIN);
const error = ref<string | null>(null);

/** Daftar mode AI (bawaan + custom). Izin sebenarnya ditegakkan di Rust; di sini hanya untuk tampilan. */
export function useAiModes() {
  async function load() {
    try {
      modes.value = await invoke<AiMode[]>("ai_modes_get");
      error.value = null;
    } catch (e) {
      error.value = errorText(e);
    }
  }

  /** Simpan mode custom; false bila ditolak (alasannya di `error`). */
  async function saveCustom(custom: AiMode[]): Promise<boolean> {
    try {
      modes.value = await invoke<AiMode[]>("ai_modes_set", { custom: custom.map((m) => ({ ...m, builtin: false })) });
      error.value = null;
      return true;
    } catch (e) {
      error.value = errorText(e);
      return false;
    }
  }

  const find = (id: string) => modes.value.find((m) => m.id === id);
  /** Id tak dikenal diperlakukan seperti `edit` (sama seperti pemulihan pilihan terakhir). */
  const permissionsOf = (id: string): Permissions => (find(id) ?? BUILTIN[1]).permissions;

  return { modes, error, load, saveCustom, find, permissionsOf };
}
