// Where the 置顶提醒窗 (main/ownerAlert.ts) shows (owner 2026-12-07, per device: DesktopPrefs.ownerAlertDisplay):
// 跟随当前窗口 (default: the display of the window the owner is using), 主显示器, or one display picked from a list
// (name, resolution, orientation) — e.g. a portrait side screen. A picked display is found by its Electron id and its
// stable key (name + native resolution), so a reboot that renumbers ids still finds it; when it is not connected the
// window follows the owner's window. Pure (no Electron): main passes the screen's displays.

export type AlertDisplayPref = { mode: "follow" } | { mode: "primary" } | { mode: "display"; id: number; key: string; label: string };

export const FOLLOW_DISPLAY: AlertDisplayPref = { mode: "follow" };

/** The fields of an Electron Display this reads. */
export interface DisplayLike {
  id: number;
  label?: string;
  bounds: { x: number; y: number; width: number; height: number };
  size: { width: number; height: number };
  scaleFactor: number;
  rotation: number;
}

/** A display as the pickers list it. */
export interface DisplayInfo {
  id: number;
  key: string;
  /** The platform's name (e.g. a monitor model); empty when it gives none (the picker numbers it). */
  label: string;
  /** Native pixels, as the display is turned (a portrait screen is taller than wide). */
  width: number;
  height: number;
  portrait: boolean;
  primary: boolean;
}

const KEY_MAX = 200;
const LABEL_MAX = 120;

/** Native resolution as turned (CSS size × scale). */
function nativeSize(d: DisplayLike): { width: number; height: number } {
  return { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
}

/** A key that survives a reboot renumbering ids: the name and the native resolution unturned (turning a screen keeps it). */
export function displayKey(d: DisplayLike): string {
  const { width, height } = nativeSize(d);
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return `${(d.label ?? "").trim().slice(0, LABEL_MAX)}|${long}x${short}`.slice(0, KEY_MAX);
}

export function describeDisplays(displays: readonly DisplayLike[], primaryId: number): DisplayInfo[] {
  return displays.map((d) => {
    const { width, height } = nativeSize(d);
    return { id: d.id, key: displayKey(d), label: (d.label ?? "").trim().slice(0, LABEL_MAX), width, height, portrait: height > width, primary: d.id === primaryId };
  });
}

/** A stored / sent preference, checked (main refuses anything else; absent or broken = follow). */
export function parseAlertDisplay(raw: unknown): AlertDisplayPref | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (v.mode === "follow") return { mode: "follow" };
  if (v.mode === "primary") return { mode: "primary" };
  if (v.mode === "display" && Number.isSafeInteger(v.id) && typeof v.key === "string" && v.key.length > 0 && v.key.length <= KEY_MAX) {
    const label = typeof v.label === "string" ? v.label.slice(0, LABEL_MAX) : "";
    return { mode: "display", id: v.id as number, key: v.key, label };
  }
  return null;
}

/** The preference for a listed display (what the pickers send). */
export function displayPrefOf(d: DisplayInfo): AlertDisplayPref {
  return { mode: "display", id: d.id, key: d.key, label: d.label };
}

/**
 * The display the alert shows on. A picked display: its id when the key still matches, else the one display with that
 * key; not connected → the owner's window's display (`fallback`). `ownerDisplayId` null: no visible app window.
 */
export function pickAlertDisplay(pref: AlertDisplayPref | null | undefined, displays: readonly DisplayLike[], primaryId: number, ownerDisplayId: number | null): { id: number; fallback: boolean } {
  const follow = ownerDisplayId !== null && displays.some((d) => d.id === ownerDisplayId) ? ownerDisplayId : primaryId;
  if (!pref || pref.mode === "follow") return { id: follow, fallback: false };
  if (pref.mode === "primary") return { id: primaryId, fallback: false };
  const byId = displays.find((d) => d.id === pref.id && displayKey(d) === pref.key);
  if (byId) return { id: byId.id, fallback: false };
  const byKey = displays.filter((d) => displayKey(d) === pref.key);
  if (byKey.length === 1) return { id: byKey[0]!.id, fallback: false };
  return { id: follow, fallback: true };
}

/** Words of a display option (each picker brings its locale). */
export interface DisplayWords {
  /** "显示器 {n}": a display the platform gives no name. */
  numbered: string;
  portrait: string;
  landscape: string;
  primary: string;
}

/** "DELL U2720Q · 3840×2160 · 横屏 · 主显示器" (index from 0; an unnamed display is numbered). */
export function displayText(d: DisplayInfo, index: number, w: DisplayWords): string {
  const name = d.label || w.numbered.replace("{n}", String(index + 1));
  return [name, `${d.width}×${d.height}`, d.portrait ? w.portrait : w.landscape, ...(d.primary ? [w.primary] : [])].join(" · ");
}

/** The pickers' option value of a preference / a listed display ("follow", "primary", "display:<id>"). */
export function displayOptionValue(pref: AlertDisplayPref | DisplayInfo): string {
  if ("mode" in pref) return pref.mode === "display" ? `display:${pref.id}` : pref.mode;
  return `display:${pref.id}`;
}

/**
 * The option a picker shows selected: the listed display a picked preference resolves to (its id may have changed
 * after a reboot), or null when that display is not connected (the picker adds it marked 未连接).
 */
export function selectedOption(pref: AlertDisplayPref, displays: readonly DisplayInfo[]): string | null {
  if (pref.mode !== "display") return pref.mode;
  const hit = displays.find((d) => d.id === pref.id && d.key === pref.key) ?? (displays.filter((d) => d.key === pref.key).length === 1 ? displays.find((d) => d.key === pref.key) : undefined);
  return hit ? displayOptionValue(hit) : null;
}

/** The preference an option value stands for (null: not one of the listed options). */
export function prefOfOption(value: string, displays: readonly DisplayInfo[]): AlertDisplayPref | null {
  if (value === "follow") return FOLLOW_DISPLAY;
  if (value === "primary") return { mode: "primary" };
  const d = displays.find((x) => displayOptionValue(x) === value);
  return d ? displayPrefOf(d) : null;
}
