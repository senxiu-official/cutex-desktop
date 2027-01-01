// Clean-ups after a Shelf close that did not finish (review of a0c4df3cc P2-1): a terminal's PTY, a web page, a side chat
// still on its host after its tab left the Shelf. They are kept here, not in the one-at-a-time Shelf toast, so a later
// toast (another failure, 「已关闭… · 撤销」) never takes the way to them away:
// - every unfinished one is in one list; components/side/ShelfToast draws it as one card above the toast
//   (「N 个标签已关闭，但没能在后台结束 · 重试 · 不再处理」), which stays until each is done or the owner lets it be;
// - its × folds it into a small mark at the same place (「⚠ N 个未结束」), which opens it again: still there after the toast
//   area has moved on, never in the way;
// - 重试 runs every one again (side by side); one that now finishes leaves the list, a later failure joins it.
// Shell code: the components' clean-ups come in as callbacks (lib/sideServices closeSideInstances, the side chat's
// abandoned open).
import { create } from "zustand";

export interface UnfinishedCleanup {
  key: number;
  page?: boolean;
  /** The tab's title when it closed. */
  name: string;
  /** The clean-up again: true = done. */
  run: () => Promise<boolean>;
}

interface State {
  items: readonly UnfinishedCleanup[];
  /** Folded into its small mark by the owner (a new failure opens it again). */
  folded: boolean;
  retrying: boolean;
}

export const useUnfinishedCleanups = create<State>(() => ({ items: [], folded: false, retrying: false }));

let seq = 0;

export const CLOSE_CLEANUP_MS = 20_000;

export interface CloseCleanup {
  name: string;
  kind?: string;
  run: () => boolean | void | Promise<boolean | void>;
}

async function cleanupWithin(run: CloseCleanup["run"]): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), CLOSE_CLEANUP_MS); });
    return (await Promise.race([Promise.resolve().then(run), late])) !== false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function runCloseCleanups(cleanups: readonly CloseCleanup[]): Promise<void> {
  await Promise.all(cleanups.map(async ({ name, kind, run }) => {
    const page = kind === "browser.tab" || kind === "browser.site" || kind === "browser.service";
    // Page close is serialized behind the tab's last mount. A late IPC reply
    // still settles this exact notice, even after the Shelf stopped waiting.
    let done = false;
    const attempt = () => cleanupWithin(page ? async () => {
      if (await run() === false) return false;
      done = true;
      const state = useUnfinishedCleanups.getState();
      if (state.items.some(item => item.run === attempt))
        useUnfinishedCleanups.setState({ items: state.items.filter(item => item.run !== attempt) });
      return true;
    } : run);
    if (!(await attempt()) && !done) noteUnfinishedCleanup(name, attempt, page);
  }));
}

/** A clean-up that failed (false, a throw, its time up): kept until it is done or the owner lets it be. */
export function noteUnfinishedCleanup(name: string, run: () => Promise<boolean>, page = false): void {
  const item: UnfinishedCleanup = { key: ++seq, name, run, page };
  useUnfinishedCleanups.setState((s) => ({ items: [...s.items, item], folded: false }));
}

/** 重试: every unfinished clean-up again, side by side; those done leave the list. */
export async function retryUnfinishedCleanups(): Promise<void> {
  const { items, retrying } = useUnfinishedCleanups.getState();
  if (retrying || !items.length) return;
  useUnfinishedCleanups.setState({ retrying: true });
  const done = new Set<number>();
  await Promise.all(items.map(async (item) => {
    try {
      if (await item.run()) done.add(item.key);
    } catch {
      // still unfinished
    }
  }));
  useUnfinishedCleanups.setState((s) => ({ items: s.items.filter((i) => !done.has(i.key)), retrying: false }));
}

/** 不再处理: the owner lets them be (left on their hosts as they are). */
export function forgetUnfinishedCleanups(): void {
  useUnfinishedCleanups.setState({ items: [], folded: false });
}

export function foldUnfinishedCleanups(folded: boolean): void {
  useUnfinishedCleanups.setState({ folded });
}

/** Tests only. */
export function resetUnfinishedCleanups(): void {
  useUnfinishedCleanups.setState({ items: [], folded: false, retrying: false });
}
