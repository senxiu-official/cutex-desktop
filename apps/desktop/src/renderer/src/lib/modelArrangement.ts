// Model IDs (not translated labels or request models) survive catalog refreshes.
// Previously the only explicit order was the picker’s per-name modelPins list.
import { PIN_MAX, pinsFor } from "./models";
import { getUiPrefs, setUiPref, useUiPrefs } from "./prefs";

type Account = { id: string; name: string };

/** Keep absent, hidden and filtered rows in their slots when editing a subset. */
export function replaceModelSlots(previous: readonly string[], shown: readonly string[]): string[] {
  const changed = new Set(shown);
  let i = 0;
  return [...new Set([...previous, ...shown])].map(id => changed.has(id) ? shown[i++]! : id);
}

/** Unranked rows retain the automatic order, after the saved ones. */
export function arrangeModels<T>(rows: T[], ids: readonly string[] | undefined, key: (row: T) => string): T[] {
  if (!ids?.length) return rows;
  const ranks = new Map(ids.map((id, i) => [id, i]));
  const rank = (row: T) => ranks.get(key(row)) ?? ids.length;
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

export function useModelArrangement(hostId: string, profile: string, account?: Account) {
  const prefs = useUiPrefs();
  const host = prefs.modelOrders?.[hostId];
  // A picker can open with just a name before its catalog arrives, or on older hosts.
  const id = account?.id ?? (host && !Object.hasOwn(host, profile) ? Object.keys(host).find(id => host[id]?.name === profile) : undefined) ?? profile;
  const entry = host?.[id];
  const manual = entry && Array.isArray(entry.ids) && entry.ids.every(id => typeof id === "string") &&
    Number.isInteger(entry.count) && entry.count >= 0 && entry.count <= PIN_MAX ? entry : undefined;
  const name = account?.name ?? profile;
  const namedPins = pinsFor(prefs.modelPins ?? {}, hostId, name);
  const legacy = namedPins ?? pinsFor(prefs.modelPins ?? {}, hostId, id);
  const legacyKey = !namedPins && legacy ? id : name;
  const save = (ids: string[] | null, count = PIN_MAX) => {
    const all = getUiPrefs().modelOrders;
    const next = { ...all?.[hostId] };
    if (ids) next[id] = { name: account?.name ?? manual?.name ?? profile, ids, count };
    else delete next[id];
    setUiPref("modelOrders", { ...all, [hostId]: next });
  };
  return { manual, legacy, legacyKey, save };
}
