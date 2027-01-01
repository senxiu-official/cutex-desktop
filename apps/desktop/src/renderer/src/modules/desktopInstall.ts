import { DESKTOP_CHOICES, DESKTOP_REQUIREMENTS, desktopSelection, type DesktopInstallPreset, type DesktopTestPreset } from "../../../shared/desktopInstall";
import { BAIDU_PAN_FEATURE } from "../../../shared/baiduPan";
import { hostSwitched, moduleMetadata } from "../../../shared/moduleMetadata";
import { comparePackVersions, isUpgradePackId, type ModulePacksBridge, type ModulePacksView } from "../../../shared/modulePacks";
import { DEFAULT_FLIPS, markDefaultFlips, pinFlippedDefaults } from "./defaultFlips";
import type { PackRuntime } from "./packs";
import type { AppModuleHost } from "./slots";
import { MODULES_PREFS_KEY, type HostInput, type KeyValueStorage } from "./types";

export const DESKTOP_RECEIPT = "cutex-desktop.install.v1";
export function installSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}
type Switches = Pick<AppModuleHost, "modules" | "isEnabled" | "setEnabled" | "statuses">;
type Source = "bundled" | "installed" | "online" | "offline";
type Block = "host" | "unlisted" | "incompatible" | "dependency" | "managed";
type Choice = {
  id: string; source: Source; version?: string; serial?: number; installId?: string;
  bytes: number; expanded: number; block?: Block; requiredBy: string[];
};
export type DesktopPlan = {
  preset: DesktopInstallPreset; waitingForHost: boolean; requested: string[]; items: Choice[]; bytes: number; expanded: number;
};
type Entry = Choice & { result: "pending" | "enabled" | "kept" | "failed" | "skipped" | "restored" | "retained"; added?: boolean };
export type DesktopReceipt = {
  v: 1; state: "existing" | "new" | "applying" | "done" | "undoing" | "undone";
  preset?: DesktopInstallPreset; requested: string[]; entries: Entry[]; hostId?: string;
};

function validEntry(entry: Entry) {
  return DESKTOP_CHOICES.includes(entry.id) &&
    ["bundled", "installed", "online", "offline"].includes(entry.source) &&
    ["pending", "enabled", "kept", "failed", "skipped", "restored", "retained"].includes(entry.result) &&
    Array.isArray(entry.requiredBy) && entry.requiredBy.every(id => DESKTOP_REQUIREMENTS.get(id)?.includes(entry.id)) &&
    (entry.version === undefined || typeof entry.version === "string") &&
    (entry.installId === undefined || (typeof entry.installId === "string" && /^[a-f0-9]{32}$/.test(entry.installId))) &&
    (entry.added === undefined || entry.added === false ||
      (entry.added === true && !!entry.installId && (entry.source === "online" || entry.source === "offline")));
}

export function receiptFrom(raw: string | null): DesktopReceipt | null {
  if (!raw) return null;
  try {
    const value: DesktopReceipt = JSON.parse(raw);
    if (value.v !== 1 || !["existing", "new", "applying", "done", "undoing", "undone"].includes(value.state) ||
        !Array.isArray(value.requested) || !value.requested.every(id => DESKTOP_CHOICES.includes(id)) ||
        !Array.isArray(value.entries) || !value.entries.every(validEntry)) return null;
    if (value.state === "new" || value.state === "existing") return !value.entries.length && !value.requested.length ? value : null;
    if (!value.preset || !["slim", "standard", "custom"].includes(value.preset)) return null;
    const selected = desktopSelection(value.preset, value.requested);
    // Standard receipts list only the features offered by that host, in canonical order.
    const order = value.preset === "standard" ? selected.filter(id => value.requested.includes(id)) : selected;
    if (value.preset === "standard" && (order.length !== value.requested.length || order.some((id, index) => value.requested[index] !== id))) return null;
    if (value.entries.some((entry, index) => order[index] !== entry.id)) return null;
    return value;
  } catch { return null; }
}

function write(storage: KeyValueStorage, value: DesktopReceipt) {
  const raw = JSON.stringify(value);
  storage.setItem(DESKTOP_RECEIPT, raw);
  if (storage.getItem(DESKTOP_RECEIPT) !== raw) throw Error("receipt_unavailable");
}

export function initializeDesktopInstall(storage: KeyValueStorage, host: Pick<Switches, "modules">,
  previousSettings: boolean, testPreset?: DesktopTestPreset) {
  const raw = storage.getItem(DESKTOP_RECEIPT);
  const hasPrefs = storage.getItem(MODULES_PREFS_KEY) !== null;
  // accountRenamePrime captured prior settings (including an old start marker) before
  // noteAppLaunch wrote this launch. Reading the live start key would reject every fresh install.
  const fresh = raw === null && !previousSettings && !hasPrefs &&
    !DEFAULT_FLIPS.some(flip => storage.getItem(flip.marker) !== null);
  const resume = !hasPrefs && receiptFrom(raw)?.state === "new";
  if (raw === null) {
    const receipt: DesktopReceipt = { v: 1, state: fresh ? "new" : "existing", requested: [], entries: [] };
    try { write(storage, receipt); } catch {
      if (!fresh) pinFlippedDefaults(storage);
      return;
    }
  }
  if (!fresh && !resume) {
    pinFlippedDefaults(storage);
    return;
  }
  markDefaultFlips(storage);
  if (storage.getItem(MODULES_PREFS_KEY) !== null) return;
  const seed = fresh ? testPreset : undefined;
  const selected = new Set(seed === "all" ? DESKTOP_CHOICES : desktopSelection(seed ?? "slim"));
  const enabled = Object.fromEntries(DESKTOP_CHOICES.filter(id =>
    !hostSwitched(id) && !host.modules.some(module => module.id === id && module.required)).map(id =>
    [id, selected.has(id) && !isUpgradePackId(id) && host.modules.some(module => module.id === id)]));
  const prefs = JSON.stringify({ v: 1, enabled, place: {} });
  storage.setItem(MODULES_PREFS_KEY, prefs);
  if (seed && storage.getItem(MODULES_PREFS_KEY) === prefs) {
    try { write(storage, { v: 1, state: "existing", requested: [], entries: [] }); } catch { return; }
  }
}

export function desktopPlan(preset: DesktopInstallPreset, custom: readonly string[], host: Pick<Switches, "modules">,
  focus: HostInput, runtime: PackRuntime): DesktopPlan {
  // A null feature set is still loading. An empty set is a valid reply from an older host.
  if (preset === "standard" && focus.features === null) {
    return { preset, waitingForHost: true, requested: [], items: [], bytes: 0, expanded: 0 };
  }
  const selected = desktopSelection(preset, custom);
  const requested = preset === "custom" ? selected.filter(id => custom.includes(id)) : selected;
  const index = runtime.view?.index;
  const items: Choice[] = [];
  for (const id of selected) {
    const def = host.modules.find(module => module.id === id);
    const installed = runtime.view?.installed.find(pack => pack.id === id);
    const available = index?.packs.filter(pack => pack.id === id) ?? [];
    const offer = available.filter(pack => pack.compat === "ok").sort((left, right) => comparePackVersions(right.version, left.version))[0];
    const requiredBy = selected.filter(other => DESKTOP_REQUIREMENTS.get(other)?.includes(id));
    const requires = def?.requires;
    const listed = id === "baidu-pan" ? BAIDU_PAN_FEATURE : moduleMetadata(id)?.listedWith;
    let block: Block | undefined;
    if (def?.required || hostSwitched(id) || installed?.local || runtime.view?.local.held.some(pack => pack.id === id) ||
        (def && runtime.bundled && !Object.hasOwn(runtime.bundled, id) && !runtime.active[id])) block = "managed";
    else if ((requires?.hostKinds && !requires.hostKinds.includes(focus.kind)) ||
      (listed && !focus.features?.has(listed)) || requires?.capabilities?.some(feature => !focus.features?.has(feature))) block = "host";
    else if (items.some(item => item.block && item.requiredBy.includes(id))) block = "dependency";
    else if (!def && (installed || runtime.view?.broken.some(pack => pack.id === id) || (available.length && !offer))) block = "incompatible";
    else if (!def && (!offer || offer.unpackedBytes === undefined)) block = "unlisted";
    // Standard follows the current host. Custom keeps disabled rows with an explanation.
    // Standard currently has no dependencies. If added, propagate prerequisite blocks before filtering.
    if (preset === "standard" && block === "host") continue;
    const target = !def && !block ? offer : undefined;
    const source = def ? runtime.active[id] ? "installed" : "bundled" : index?.offline ? "offline" : "online";
    items.push({ id, source, requiredBy, block, bytes: target?.size ?? 0, expanded: target?.unpackedBytes ?? 0,
      version: target?.version ?? runtime.active[id] ?? runtime.bundled?.[id] ?? undefined, serial: target ? index?.serial : undefined, installId: installed?.installId });
  }
  for (const item of [...items].reverse()) {
    if (!requested.includes(item.id) && item.requiredBy.every(id => items.some(other => other.id === id && other.block))) item.block ??= "dependency";
  }
  return { preset, waitingForHost: false, requested: preset === "standard" ? items.map(item => item.id) : requested, items,
    bytes: items.reduce((total, item) => total + (!item.block && item.source === "online" ? item.bytes : 0), 0),
    expanded: items.reduce((total, item) => total + (item.block ? 0 : item.expanded), 0) };
}

export interface DesktopActions {
  storage: KeyValueStorage;
  host: Switches;
  api: Pick<ModulePacksBridge, "installMissing" | "undoInstall">;
  runtime(): PackRuntime;
  settle(view: ModulePacksView): Promise<void>;
  changed(): void;
}

function record(actions: DesktopActions, receipt: DesktopReceipt) {
  write(actions.storage, receipt);
  actions.changed();
}

function currentInstall(actions: DesktopActions, id: string) {
  return actions.runtime().view?.installed.find(pack => pack.id === id);
}

async function removeAdded(actions: DesktopActions, entry: Entry) {
  if (!entry.added || !entry.installId) return;
  const current = currentInstall(actions, entry.id);
  if (!current || current.local || current.installId !== entry.installId || !actions.api.undoInstall) throw Error("installation_changed");
  await actions.settle(await actions.api.undoInstall({ id: entry.id, installId: entry.installId }));
  if (currentInstall(actions, entry.id)) throw Error("remove_failed");
  entry.added = false;
}

export async function applyDesktopPlan(actions: DesktopActions, plan: DesktopPlan, hostId: string) {
  if (plan.waitingForHost) throw Error("host_pending");
  const { storage, host, api } = actions;
  const previous = receiptFrom(storage.getItem(DESKTOP_RECEIPT));
  if (!previous || !["new", "undone"].includes(previous.state)) throw Error("receipt_changed");
  const receipt: DesktopReceipt = { v: 1, state: "applying", preset: plan.preset, requested: plan.requested, entries: [], hostId };
  record(actions, receipt);
  for (const item of plan.items) {
    const { id } = item;
    const dependencies = DESKTOP_REQUIREMENTS.get(id) ?? [];
    const existing = currentInstall(actions, id);
    const skip = item.block || dependencies.some(parent => !host.isEnabled(parent)) || existing?.local ||
      item.installId !== existing?.installId || hostSwitched(id) || host.modules.some(def => def.id === id && def.required);
    const entry: Entry = { ...item, result: skip ? "skipped" : host.isEnabled(id) ? "kept" : "pending" };
    receipt.entries.push(entry);
    record(actions, receipt);
    if (entry.result !== "pending") continue;
    try {
      if (item.source === "offline" || item.source === "online") {
        if (!api.installMissing || !item.version || item.serial === undefined) throw Error("missing_quote");
        const view = await api.installMissing({ id, version: item.version, serial: item.serial, offline: item.source === "offline" });
        const installed = view.installed.find(pack => pack.id === id && !pack.local && pack.version === item.version);
        if (!installed?.installId || view.lastError?.id === id) throw Error("install_failed");
        entry.installId = installed.installId;
        entry.added = true;
        record(actions, receipt);
        await actions.settle(view);
        if (actions.runtime().active[id] !== item.version) throw Error("activation_failed");
      }
      await host.setEnabled(id, true);
      if (!host.isEnabled(id) || host.statuses().get(id)?.state.kind === "failed" ||
          (entry.added && actions.runtime().active[id] !== entry.version)) throw Error("activation_failed");
      entry.result = "enabled";
    } catch {
      entry.result = "failed";
      if (host.isEnabled(id)) await host.setEnabled(id, false);
      await removeAdded(actions, entry).catch(() => {});
    }
    record(actions, receipt);
  }
  receipt.state = "done";
  record(actions, receipt);
}

export async function undoDesktopPlan(actions: DesktopActions) {
  const { host, storage } = actions;
  const receipt = receiptFrom(storage.getItem(DESKTOP_RECEIPT));
  if (!receipt || !["applying", "done", "undoing"].includes(receipt.state)) throw Error("receipt_changed");
  receipt.state = "undoing";
  record(actions, receipt);
  for (const entry of [...receipt.entries].reverse()) {
    if (!["enabled", "pending"].includes(entry.result) && !entry.added) continue;
    const { id } = entry;
    const current = currentInstall(actions, id);
    const needed = host.modules.some(def => host.isEnabled(def.id) && def.requires?.modules?.includes(id)) ||
      entry.requiredBy.some(child => host.isEnabled(child));
    if (needed || hostSwitched(id) || current?.local || entry.installId !== current?.installId ||
      host.modules.some(def => def.id === id && def.required) || (entry.result === "enabled" && !host.isEnabled(id))) {
      entry.result = "retained";
    } else {
      entry.result = "pending";
      record(actions, receipt);
      if (host.isEnabled(id)) await host.setEnabled(id, false);
      if (host.isEnabled(id)) throw Error("switch_failed");
      await removeAdded(actions, entry);
      entry.result = "restored";
    }
    record(actions, receipt);
  }
  receipt.state = "undone";
  record(actions, receipt);
}
