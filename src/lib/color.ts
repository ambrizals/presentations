/** Ubah warna CSS hasil getComputedStyle ke #rrggbb; null bila transparan atau tak dikenali. */
export function toHex(css: string): string | null {
  const s = css.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return "#" + m[1].split("").map((c) => c + c).join("");
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return "#" + m[1];
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    return "#" + [1, 2, 3].map((i) => Math.min(255, Number(m![i])).toString(16).padStart(2, "0")).join("");
  }
  return null;
}

export const isHex = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s);
