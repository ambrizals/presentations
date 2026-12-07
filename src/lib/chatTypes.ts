/** Tipe bersama untuk chat, thread (sesi chat), dan ringkasan konteks. */
export type ChatMode = "ask" | "edit";

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Waktu pesan dibuat (ms epoch); kosong pada pesan lama yang tersimpan sebelum fitur ini. */
  ts?: number;
  /** Pesan galat; item ini tidak dikirim ke model. */
  error?: string;
  /** Catatan sistem (mis. pemadatan gagal); tampil netral dan tidak dikirim ke model. */
  notice?: string;
  /** Instruksi yang bisa dicoba ulang. */
  retry?: string;
  retryMode?: ChatMode;
  /** Mode saat pesan user dikirim. */
  mode?: ChatMode;
  /** Hasil AI yang diterapkan ke file. */
  applied?: boolean;
  /** Nama snapshot sebelum hasil ini, untuk Urungkan. */
  undoName?: string;
  undone?: boolean;
}

/** Ringkasan percakapan lama. `upto` = jumlah item pertama (indeks eksklusif) yang sudah diringkas. */
export interface ThreadSummary {
  text: string;
  upto: number;
  at: number;
  auto: boolean;
}

/** Satu sesi chat pada satu presentasi. */
export interface Thread {
  id: string;
  title: string;
  titleAuto: boolean;
  createdAt: number;
  updatedAt: number;
  items: ChatItem[];
  summary: ThreadSummary | null;
  /** Ringkasan sebelum pemadatan terakhir, untuk Batalkan. */
  summaryPrev: ThreadSummary | null;
}

export interface ThreadMeta {
  id: string;
  title: string;
  titleAuto: boolean;
  updatedAt: number;
  count: number;
}
