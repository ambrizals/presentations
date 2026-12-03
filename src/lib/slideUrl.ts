// URL ke custom scheme `slide://`. Tidak memakai convertFileSrc karena ia meng-encode
// "/" menjadi %2F sehingga path relatif aset di dalam HTML tidak ter-resolve.
const isWindows = navigator.userAgent.includes("Windows");

export interface SlideUrlOpts {
  /** edit = Studio (editor visual), thumb = miniatur tanpa interaksi; kosong = Viewer biasa. */
  mode?: "edit" | "thumb";
  /** Slide tujuan (id atau nomor). */
  hash?: string;
  /** Studio saja: sajikan draft `index.html` di memori (auto save mati) bila ada. Viewer tidak memakainya. */
  draft?: boolean;
}

export function slideUrl(id: string, file = "index.html", opts: SlideUrlOpts = {}): string {
  const path = [id, ...file.split("/")].map(encodeURIComponent).join("/");
  const base = isWindows ? `http://slide.localhost/${path}` : `slide://localhost/${path}`;
  const params = [opts.mode ? `mode=${opts.mode}` : "", opts.draft ? "draft=1" : ""].filter(Boolean);
  const query = params.length ? `?${params.join("&")}` : "";
  const hash = opts.hash && /^[\w-]+$/.test(opts.hash) ? `#${opts.hash}` : "";
  return base + query + hash;
}
