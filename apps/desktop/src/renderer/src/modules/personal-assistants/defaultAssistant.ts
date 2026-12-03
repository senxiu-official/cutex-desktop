// 默认助理 (owner 2026-11-27): the first assistant created is the default and the owner can switch it; the title-bar
// button opens its conversation. Where cutex keeps it (r302 owner settings on the desktop's settings host,
// ./ownerSettings) that record is the default; otherwise, and until the record is initialised, it stays on this device.
// A stored default that no longer exists (or whose host is not connected) falls back to the first one for display.
import { useSyncExternalStore } from "react";
import { usePa } from "../../lib/personalAssistantStore";
import type { PaRow } from "./paHooks";
import { hostOfInstance, loadOwnerSettings, onOwnerSettingsChanged, ownerSettings, saveOwnerDefault, subscribeOwnerSettings, type DeviceStore } from "./ownerSettings";

const KEY = "cutex-desktop.personal-assistants.default";

export interface DefaultAssistantRef {
  hostId: string;
  assistantId: string;
}

const listeners = new Set<() => void>();
let cached: DefaultAssistantRef | null | undefined;

function readDevice(): DefaultAssistantRef | null {
  if (cached !== undefined) return cached;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<DefaultAssistantRef> | null;
    cached = v && typeof v.hostId === "string" && typeof v.assistantId === "string" ? { hostId: v.hostId, assistantId: v.assistantId } : null;
  } catch {
    cached = null;
  }
  return cached;
}

function writeDevice(ref: DefaultAssistantRef | null): void {
  cached = ref;
  try {
    if (ref) localStorage.setItem(KEY, JSON.stringify(ref));
    else localStorage.removeItem(KEY);
  } catch {
    // this device only
  }
  for (const l of listeners) l();
}

/** The device value as ./ownerSettings migrates it. */
export const deviceDefault: DeviceStore = { read: readDevice, drop: () => writeDevice(null) };

let shown: { key: string; ref: DefaultAssistantRef | null } = { key: "", ref: null };
/** The default now: cutex's initialised record (mapped to this desktop's host), else the device value. Stable object. */
function read(): DefaultAssistantRef | null {
  const rec = ownerSettings();
  let ref: DefaultAssistantRef | null;
  if (rec?.initialized) {
    const d = rec.defaultAssistant;
    const hostId = d ? hostOfInstance(d.instanceId) : null;
    ref = d && hostId ? { hostId, assistantId: d.assistantId } : null;
  } else ref = readDevice();
  const key = ref ? `${ref.hostId}\n${ref.assistantId}` : "";
  if (key !== shown.key) shown = { key, ref };
  return shown.ref;
}

export function getDefaultAssistant(): DefaultAssistantRef | null {
  return read();
}

/** Sets the default (cutex's record where it keeps one, else this device). */
export function setDefaultAssistant(ref: DefaultAssistantRef | null): void {
  if (ownerSettings()) {
    void saveOwnerDefault(ref, deviceDefault).then((kept) => kept || writeDevice(ref), () => {});
    return;
  }
  writeDevice(ref);
}

/** Set it only when none is set yet (the first assistant created becomes the default); an explicit null in cutex stays. */
export function adoptFirstAssistant(ref: DefaultAssistantRef): void {
  const rec = ownerSettings();
  if (rec ? rec.initialized : !!readDevice()) return;
  if (rec && readDevice()) return;
  setDefaultAssistant(ref);
}

/** Reads cutex's record (and migrates the device value); called when the settings host connects. */
export function syncDefaultAssistant(): Promise<unknown> {
  return loadOwnerSettings(deviceDefault).catch(() => null);
}

/** The settings host announced a change. */
export function defaultAssistantChanged(hostId: string): void {
  onOwnerSettingsChanged(hostId, deviceDefault);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const offs = [subscribeOwnerSettings(l), usePa.subscribe(l)];
  return () => {
    listeners.delete(l);
    for (const off of offs) off();
  };
};

export function useDefaultAssistantRef(): DefaultAssistantRef | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** The default among the rows read: the stored one, else the first (rail order). */
export function defaultRow<R extends Pick<PaRow, "hostId" | "assistant">>(rows: readonly R[], stored: DefaultAssistantRef | null): R | null {
  return (stored && rows.find((r) => r.hostId === stored.hostId && r.assistant.id === stored.assistantId)) || rows[0] || null;
}

/** For tests: forget the cached value. */
export function resetDefaultAssistantCache(): void {
  cached = undefined;
  shown = { key: "", ref: null };
}
