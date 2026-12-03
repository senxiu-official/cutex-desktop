// Model picker helpers: per-profile pinned models (Claude-style "first few + More models").
// Pins are a desktop UI preference (ui prefs `modelPins`, keyed by host id, then profile name), in the owner's order
// (owner 2026-11-29: arrange the 4–5 most used; the rest under 「更多模型」).

/** Without explicit pins, the first few models of the catalog are shown up front (a folded Claude list:
 *  its primary rows, cutex-client models/claudeModels). */
export const DEFAULT_PINNED = 4;

export function splitPinned<T extends { model: string }>(models: readonly T[], pins: readonly string[] | undefined, defaultCount = DEFAULT_PINNED): { pinned: T[]; rest: T[] } {
  const pinned = pins ? pins.map((p) => models.find((m) => m.model === p)).filter((m): m is T => !!m) : models.slice(0, defaultCount);
  return { pinned, rest: models.filter((m) => !pinned.includes(m)) };
}

/** Pin list after toggling `model`; starts from the implicit default pins the first time. */
export function togglePinned(models: readonly { model: string }[], pins: readonly string[] | undefined, model: string, defaultCount = DEFAULT_PINNED): string[] {
  const current = pins ? [...pins] : models.slice(0, defaultCount).map((m) => m.model);
  return current.includes(model) ? current.filter((m) => m !== model) : [...current, model];
}

/** Pins shown at the top of the menu (owner 2026-11-29: 4–5 models). */
export const PIN_MAX = 5;

/** `pins` with `model` added at the end or removed; null when adding would pass PIN_MAX. */
export function pinToggled(pins: readonly string[], model: string): string[] | null {
  if (pins.includes(model)) return pins.filter((m) => m !== model);
  return pins.length >= PIN_MAX ? null : [...pins, model];
}

/** `pins` with `model` moved by `delta` places (clamped); unchanged when it is not pinned. */
export function pinMoved(pins: readonly string[], model: string, delta: number): string[] {
  const from = pins.indexOf(model);
  if (from < 0) return [...pins];
  const to = Math.max(0, Math.min(pins.length - 1, from + delta));
  const next = pins.filter((m) => m !== model);
  next.splice(to, 0, model);
  return next;
}

/** `pins` with `model` dropped at `before`'s place (a drag); null `before` = the end. */
export function pinDropped(pins: readonly string[], model: string, before: string | null): string[] {
  if (!pins.includes(model) || model === before) return [...pins];
  const next = pins.filter((m) => m !== model);
  const at = before === null ? next.length : next.indexOf(before);
  next.splice(at < 0 ? next.length : at, 0, model);
  return next;
}

export type ModelPins = Record<string, Record<string, string[]>>;

/** The pins of one profile on one host (undefined = never pinned: the catalog's first few). */
export function pinsFor(all: ModelPins, hostId: string, profile: string): string[] | undefined {
  const host = all[hostId];
  const pins = host && typeof host === "object" && !Array.isArray(host) ? host[profile] : undefined;
  return Array.isArray(pins) ? pins : undefined;
}

/** `all` with one profile's pins replaced on one host (other hosts / profiles untouched). */
export function withPins(all: ModelPins, hostId: string, profile: string, pins: string[]): ModelPins {
  const host = all[hostId];
  const current = host && typeof host === "object" && !Array.isArray(host) ? host : {};
  return { ...all, [hostId]: { ...current, [profile]: pins } };
}

/**
 * The effort levels the composer offers: only what the current model advertises (`model/list`).
 * An empty list says why: `unlisted` (the list is not loaded / does not name the current model) or
 * `none` (the model advertises no levels) — never guessed levels the runtime then rejects
 * (owner 2026-10-18: a Claude agent refused "does not advertise the selected effort").
 */
export function composerEfforts(models: readonly { model: string; id?: string; efforts: string[] }[] | null | undefined, current: string | null): { efforts: string[]; empty: "unlisted" | "none" | null } {
  const row = current ? models?.find((m) => m.model === current || m.id === current) : undefined;
  if (!row) return { efforts: [], empty: "unlisted" };
  return { efforts: row.efforts, empty: row.efforts.length ? null : "none" };
}

/** Unknown, empty or stale lists cannot establish that a model is unavailable. */
export function unlistedModel(models: readonly { model?: string; id?: string; requestModel?: string | null }[] | null | undefined, current: string | null | undefined, ready: boolean): boolean {
  return !!(ready && models?.length && current && !models.some(m => m.model === current || m.id === current || m.requestModel === current));
}
