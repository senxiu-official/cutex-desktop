// Optional modules lend the read-only overlay a snapshot of their existing
// caches. Mounting their normal status or badge hooks would start a load.
interface Readers {
  alarms(host: string, agent: string): number;
  workflows(host: string): { pending: number; running: number };
}

export const overlayCounts: Partial<Readers> = {};

export function lendOverlayCounts<K extends keyof Readers>(signal: AbortSignal, key: K, read: Readers[K]) {
  overlayCounts[key] = read;
  signal.addEventListener("abort", () => {
    if (overlayCounts[key] === read) delete overlayCounts[key];
  }, { once: true });
}
