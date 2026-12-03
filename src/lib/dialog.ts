import { ask } from "@tauri-apps/plugin-dialog";
import { t } from "../i18n";

export interface ConfirmOptions {
  title?: string;
  okLabel?: string;
  cancelLabel?: string;
}

/**
 * Konfirmasi native yang BENAR-BENAR menunggu jawaban pengguna.
 *
 * Jangan memakai `window.confirm`: plugin dialog Tauri menggantinya dengan fungsi async yang
 * mengembalikan Promise, sehingga `if (!confirm(...))` selalu lolos (Promise itu truthy) dan aksi
 * jalan sebelum pengguna menjawab. Bila dialog gagal dibuka, hasilnya `false` (aksi dibatalkan).
 */
export async function confirmAction(message: string, opts: ConfirmOptions = {}): Promise<boolean> {
  try {
    return (await ask(message, {
      title: opts.title ?? t("common.confirmTitle"),
      kind: "warning",
      okLabel: opts.okLabel ?? t("common.delete"),
      cancelLabel: opts.cancelLabel ?? t("common.cancel"),
    })) === true;
  } catch (e) {
    console.error("confirmAction:", e);
    return false;
  }
}
