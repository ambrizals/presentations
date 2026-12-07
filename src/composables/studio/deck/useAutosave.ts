import { ref, watch, type Ref } from "vue";

const KEY = (id: string) => `studio.autosave.${id}`;

/**
 * Pengaturan auto save satu presentasi. Disimpan per perangkat (localStorage, kunci per deck);
 * bawaan aktif. Nilai selain "0" dianggap aktif supaya data rusak tidak mematikan penyimpanan.
 */
export function useAutosave(id: () => string): Ref<boolean> {
  const read = () => {
    try {
      return localStorage.getItem(KEY(id())) !== "0";
    } catch {
      return true;
    }
  };
  const enabled = ref(read());
  watch(enabled, (on) => {
    try {
      localStorage.setItem(KEY(id()), on ? "1" : "0");
    } catch {
      /* penyimpanan penuh/dinonaktifkan: pengaturan berlaku untuk sesi ini saja */
    }
  });
  return enabled;
}
