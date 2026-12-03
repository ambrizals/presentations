import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Panggil perintah tiruan di server e2e. */
export const api = (cmd, args = {}) =>
  fetch(`http://localhost:${process.env.E2E_API_PORT ?? 8099}/__api/${cmd}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args),
  })
    .then((r) => r.json())
    .then((j) => {
      if (j.error) throw new Error(j.error);
      return j.result;
    });

/** Folder tangkapan layar (E2E_OUT, atau folder sementara). */
export const dir = process.env.E2E_OUT ?? path.join(os.tmpdir(), "studio-e2e-shots");
fs.mkdirSync(dir, { recursive: true });

// Setiap skenario berjalan di proses sendiri dan mulai dari keadaan bersih.
await api("__reset");
await api("__reset_prefs");
await api("__reset_deck");
// Sebagian besar skenario menulis selektor/teks dalam bahasa Indonesia, jadi mulai dari bahasa itu.
// (scenario-language.mjs mengosongkan pilihan ini sendiri untuk menguji deteksi bahasa sistem.)
await api("app_set_language", { language: "id" });

/** Library sementara di server (untuk membaca index.html yang ditulis aplikasi). */
export const LIB = await api("get_library_path");
export const deckFile = (id = "belajar-variabel") => path.join(LIB, id, "index.html");
