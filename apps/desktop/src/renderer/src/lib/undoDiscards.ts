// Upgrade undo records this window gave up, per host (the 「{{agent}}程序」 page's 放弃撤销并删除). 开始使用's 撤销安装
// waits after a refusal that named undo records until one was given up after it: the host's component list
// (`pinnedBy`) does not count undo records, so 再检查一次 cannot see them go.
const given = new Map<string, number>();

export function noteUndoDiscarded(host: string): void {
  given.set(host, (given.get(host) ?? 0) + 1);
}

export function undoDiscards(host: string): number {
  return given.get(host) ?? 0;
}
