// 开始使用 「装完可撤销」 (0.3.0 plan batch C): which component versions this desktop installed through runtime setup, per
// host — from 「你想用什么」, the Gemini setup or a runtime card in 设置 → 运行时, at any time before. Only those offer
// 撤销安装; a runtime that was there before, or came some other way, is managed in 设置 → 运行时. cutex still decides:
// it refuses a version that agents use or that is no longer the only, selected one.
const KEY = "cutex-desktop.setupInstalls";
const MAX_HOSTS = 32;

type Receipts = Record<string, Record<string, string>>;

function read(storage: Storage | undefined): Receipts {
  try {
    const raw = storage?.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Receipts = {};
    for (const [host, rows] of Object.entries(v as Record<string, unknown>)) {
      if (!rows || typeof rows !== "object" || Array.isArray(rows)) continue;
      const kept = Object.entries(rows as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string");
      if (kept.length) out[host] = Object.fromEntries(kept);
    }
    return out;
  } catch {
    return {};
  }
}

function write(storage: Storage | undefined, receipts: Receipts): void {
  try {
    const hosts = Object.keys(receipts);
    for (const host of hosts.slice(0, Math.max(0, hosts.length - MAX_HOSTS))) delete receipts[host];
    if (Object.keys(receipts).length) storage?.setItem(KEY, JSON.stringify(receipts));
    else storage?.removeItem(KEY);
  } catch {
    // Storage full or blocked: the undo is simply not offered.
  }
}

const local = (): Storage | undefined => (typeof localStorage === "undefined" ? undefined : localStorage);

/** The version of `component` this desktop installed on `hostId` from 开始使用, or null. */
export function installReceipt(hostId: string, component: string, storage = local()): string | null {
  return read(storage)[hostId]?.[component] ?? null;
}

/** cutex accepted the install (202). */
export function recordInstall(hostId: string, component: string, version: string, storage = local()): void {
  const receipts = read(storage);
  const { [hostId]: rows = {}, ...rest } = receipts;
  write(storage, { ...rest, [hostId]: { ...rows, [component]: version } });
}

/** The uninstall finished (lib/runtimeSetupStore); the next install writes a new receipt. */
export function forgetInstall(hostId: string, component: string, storage = local()): void {
  const receipts = read(storage);
  const rows = receipts[hostId];
  if (!rows?.[component]) return;
  const { [component]: _gone, ...left } = rows;
  if (Object.keys(left).length) receipts[hostId] = left;
  else delete receipts[hostId];
  write(storage, receipts);
}
