export interface FloatingOpts {
  /** Arah yang diinginkan; dibalik otomatis bila ruangnya terlalu sempit. */
  up: boolean;
  minWidth: number;
}

/** Posisi `fixed` untuk popover yang selalu berada di dalam jendela (tidak terpotong overflow panel). */
export function floatingStyle(anchor: HTMLElement, { up, minWidth }: FloatingOpts): Record<string, string> {
  const r = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const width = Math.min(Math.max(r.width, minWidth), vw - margin * 2);
  const left = Math.min(Math.max(r.left, margin), vw - width - margin);
  const spaceUp = r.top - margin - 4;
  const spaceDown = vh - r.bottom - margin - 4;
  const goUp = up ? spaceUp >= 140 || spaceUp >= spaceDown : !(spaceDown >= 140 || spaceDown >= spaceUp);
  const maxHeight = Math.max(80, Math.min(280, goUp ? spaceUp : spaceDown));
  const style: Record<string, string> = {
    position: "fixed",
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${maxHeight}px`,
  };
  if (goUp) style.bottom = `${vh - r.top + 4}px`;
  else style.top = `${r.bottom + 4}px`;
  return style;
}
