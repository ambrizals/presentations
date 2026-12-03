/** Batasi jumlah iframe thumbnail yang dimuat bersamaan agar Studio tetap responsif. */
const MAX = 2;
let running = 0;
const waiting: (() => void)[] = [];

export function acquireThumbSlot(): Promise<() => void> {
  return new Promise((resolve) => {
    const start = () => {
      running++;
      let released = false;
      resolve(() => {
        if (released) return;
        released = true;
        running--;
        waiting.shift()?.();
      });
    };
    if (running < MAX) start();
    else waiting.push(start);
  });
}
