import { ask, message } from "@tauri-apps/plugin-dialog";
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

export type SaveChoice = "save" | "discard" | "cancel";

export interface SaveChangesLabels {
  title: string;
  message: string;
  save: string;
  discard: string;
}

/**
 * Konfirmasi tiga pilihan untuk perubahan yang belum disimpan: Simpan / Buang / Batal.
 * Plugin mengembalikan LABEL tombol yang ditekan (atau "Yes"/"No"/"Cancel" untuk tombol bawaan).
 * Jawaban tak dikenal, atau dialog gagal dibuka, dianggap `cancel` (jangan kehilangan data).
 */
export async function askSaveChanges(labels: SaveChangesLabels): Promise<SaveChoice> {
  try {
    const cancel = t("common.cancel");
    const answer = await message(labels.message, {
      title: labels.title,
      kind: "warning",
      buttons: { yes: labels.save, no: labels.discard, cancel },
    });
    if (answer === labels.save || answer === "Yes") return "save";
    if (answer === labels.discard || answer === "No") return "discard";
    return "cancel";
  } catch (e) {
    console.error("askSaveChanges:", e);
    return "cancel";
  }
}
