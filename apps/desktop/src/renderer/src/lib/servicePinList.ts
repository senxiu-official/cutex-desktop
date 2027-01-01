// 置顶 services (owner 2026-12-06), the pure list: the owner's pinned services at the top of the Services page. Owner-only desktop
// state (prefs `servicePins`), nothing goes to cutex. Keyed by host + service ID (hostKey(hostId, slug)), so a rename
// does not matter; the last name seen is kept so a pin whose service is gone still says which one it was.

export interface ServicePin {
  /** hostKey(hostId, slug). */
  key: string;
  /** The display name when last seen (a gone service's row). */
  name: string;
}

export const SERVICE_PINS_MAX = 60;

/** Stored value → pins: well-formed entries, no duplicates, at most SERVICE_PINS_MAX. */
export function migrateServicePins(raw: unknown): ServicePin[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ServicePin[] = [];
  for (const entry of raw) {
    const key = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as { key?: unknown }).key : null;
    if (typeof key !== "string" || !key || key.length > 600 || seen.has(key)) continue;
    const name = entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string" ? (entry as { name: string }).name.slice(0, 200) : "";
    seen.add(key);
    out.push({ key, name });
    if (out.length >= SERVICE_PINS_MAX) break;
  }
  return out;
}

/** Pins with `key` added at the end (or at `index`); its name refreshed when already pinned. */
export function withPin(pins: readonly ServicePin[], key: string, name: string, index?: number): ServicePin[] {
  const rest = pins.filter((p) => p.key !== key);
  const at = index === undefined ? rest.length : Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), { key, name }, ...rest.slice(at)].slice(0, SERVICE_PINS_MAX);
}

export const withoutPin = (pins: readonly ServicePin[], key: string): ServicePin[] => pins.filter((p) => p.key !== key);

/** `key` moved before (or after) `target`. */
export function movePin(pins: readonly ServicePin[], key: string, target: string, after = false): ServicePin[] {
  const moving = pins.find((p) => p.key === key);
  if (!moving || key === target) return [...pins];
  const rest = pins.filter((p) => p.key !== key);
  const index = rest.findIndex((p) => p.key === target);
  if (index < 0) return [...pins];
  rest.splice(index + Number(after), 0, moving);
  return rest;
}

/** Remembered names follow the live services (a rename shows; a gone one keeps its last name). */
export function refreshPinNames(pins: readonly ServicePin[], names: ReadonlyMap<string, string>): ServicePin[] | null {
  let changed = false;
  const next = pins.map((p) => {
    const name = names.get(p.key);
    if (name === undefined || name === p.name) return p;
    changed = true;
    return { ...p, name };
  });
  return changed ? next : null;
}
