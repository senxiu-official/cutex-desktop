// Model display names (owner 2026-10-11): per profile, per model entry. Each profile keeps its own
// name for each of its models in cutex (`profile-model-display-names`: profile items
// `modelDisplayNames`, edited in Settings → Profiles → 模型). Display only — what is sent to cutex,
// stored in a profile, typed into an input or used as a select value stays the raw id.
//
// Resolution: the profile's entry name → the catalog display name → a catalog display name seen
// before for that id (any model list or catalog loaded so far) → the raw id. Callers pass the
// profile (id or name) whenever they know it; without one only the catalog name / id apply. The raw
// id is for tooltips only (`rawIdTitle`; UI review #16: one name per model everywhere).
// The global rule list (Settings → 通用 → 模型显示名, localStorage) is gone.
import { useEffect, useSyncExternalStore } from "react";
import type { ProfileItem } from "../../../shared/ipc";
import { onHostSwitch } from "./hostSwitch";

type NamedProfile = Pick<ProfileItem, "id" | "name" | "modelDisplayNames">;

/** profile id and name → (model id → entry name). */
let names = new Map<string, Readonly<Record<string, string>>>();
/** model id → a catalog display name seen for it ("DeepSeek V4 Flash"). */
let catalogNames = new Map<string, string>();
let version = 0;
let emitQueued = false;
let requested = false;
const listeners = new Set<() => void>();

function emit(): void {
  version++;
  for (const l of listeners) l();
}

/** Deferred: catalog names are also noted while rendering (`modelLabel`), never emit from there. */
function emitSoon(): void {
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => {
    emitQueued = false;
    emit();
  });
}

/**
 * Remember catalog display names (session model lists, profile catalogs), so a caller that only has
 * the id shows the same name as the composer's model picker.
 */
export function noteCatalogNames(entries: Iterable<{ id: string | null | undefined; displayName?: string | null }>): void {
  let changed = false;
  for (const e of entries) {
    const id = e.id?.trim();
    const name = e.displayName?.trim();
    if (!id || !name || name === id || catalogNames.get(id) === name) continue;
    catalogNames.set(id, name);
    changed = true;
  }
  if (changed) emitSoon();
}

/** Forget the remembered catalog names (host switch; tests). */
export function forgetCatalogNames(): void {
  catalogNames = new Map();
}

/** Replace all profiles' entry names (a fresh profile list). */
export function setProfileModelNames(profiles: readonly NamedProfile[]): void {
  const next = new Map<string, Readonly<Record<string, string>>>();
  for (const p of profiles) {
    const map = p.modelDisplayNames ?? {};
    next.set(p.id, map);
    next.set(p.name, map);
  }
  names = next;
  emit();
}

/** One profile changed (an edit in the profile page). */
export function updateProfileModelNames(profile: NamedProfile): void {
  const map = profile.modelDisplayNames ?? {};
  const next = new Map(names);
  // A rename leaves the old name behind; drop every key that pointed at this profile's old map.
  const old = names.get(profile.id);
  if (old) for (const [k, v] of names) if (v === old) next.delete(k);
  next.set(profile.id, map);
  next.set(profile.name, map);
  names = next;
  emit();
}

/** The profile's own name for a model entry, if it has one. */
export function entryName(profile: string | null | undefined, id: string | null | undefined): string | null {
  if (!profile || !id) return null;
  return names.get(profile)?.[id] ?? null;
}

/** Names Claude alias / mode ids (cutex-client models/claudeModels claudeAliasName, registered by i18n); null = not one. */
let aliasNamer: ((id: string) => string | null) | null = null;
export function setAliasNamer(fn: ((id: string) => string | null) | null): void {
  aliasNamer = fn;
}
/** A raw Claude catalog name for an alias ("Opus (alias)") — never shown (owner 2026-11-23: 「Opus」 / 「Opus 5.5」). */
const rawAliasName = (name: string | null | undefined) => !name || /\(alias\)\s*$/i.test(name);

/** Only plain GPT family identifiers encode a default label. A dated build, deployment
 * prefix or unknown suffix must keep its own spelling. Context sizes are never inferred. */
function gptFamily(value: string) {
  const match = /^gpt-(\d+(?:\.\d+)*)-([a-z][a-z0-9]*)(.*)$/i.exec(value);
  if (!match) return null;
  const [, version, family, suffix] = match;
  let size = "";
  if (suffix) {
    const token = /^ *\[(.+)\]$/.exec(suffix)?.[1] ?? /^ *\((.+)\)$/.exec(suffix)?.[1]
      ?? /^(?:-| *· *| +)(.+)$/.exec(suffix)?.[1];
    if (!token || !/^\d+(?:\.\d+)?[km]$/i.test(token)) return null;
    size = token.toUpperCase();
  }
  return { version, family: family!.toLowerCase(), size };
}

export function isGptFamilyId(id: string): boolean {
  return gptFamily(id) !== null;
}

export function gptFamilyLabel(id: string, catalog?: string): string | null {
  const raw = gptFamily(id);
  if (!raw) return null;
  const named = catalog && catalog !== id ? gptFamily(catalog) : raw;
  if (!named || named.family !== raw.family || named.version !== raw.version) return null;
  const size = named.size || raw.size;
  const family = raw.family[0]!.toUpperCase() + raw.family.slice(1);
  return `${family} ${raw.version}${size ? ` · ${size}` : ""}`;
}

/** An id-derived GPT fallback must not suppress a mention's first lookup of the account's catalog. */
export function hasModelName(id: string, profile: string): boolean {
  return !!(entryName(profile, id)?.trim() || catalogNames.has(id) || aliasNamer?.(id));
}

/** The name to show: the entry name, else the catalog display name, else the id ("" when none). A Claude alias whose
 *  only name is the catalog's 「Opus (alias)」 shows 「Opus」 (callers with the list fold it themselves and
 *  pass that name, with the handshake's version). An id-only alias never takes a name from the remembered names:
 *  another list's 「Opus 5.5」 is that list's handshake or answer, not this caller's (cross-review 8addfc85e #1). */
export function modelLabel(id: string | null | undefined, displayName: string | null | undefined, entry?: string | null): string {
  const catalog = displayName?.trim();
  // Only fill a gap while rendering: two lists naming one id differently (another profile's catalog
  // beside a session's model list) would otherwise overwrite each other on every render and
  // re-render each other forever (host02 2026-10-23: new-agent page froze on profile Ceobe).
  if (id && catalog && !catalogNames.has(id.trim())) noteCatalogNames([{ id, displayName: catalog }]);
  if (entry?.trim()) return entry.trim();
  if (id && aliasNamer && rawAliasName(catalog)) {
    const alias = aliasNamer(id);
    if (alias) return alias;
  }
  const name = catalog || (id ? catalogNames.get(id) : undefined);
  return (id && gptFamilyLabel(id, name)) || name || id || "";
}

/** `label(id, catalogDisplayName?, profile?)`: the shown name of a model. */
export type ModelNameFn = (id: string | null | undefined, displayName?: string | null, profile?: string | null) => string;

/** Non-React callers (menus, string builders): the name with the current profile names. */
export const modelName: ModelNameFn = (id, displayName, profile) => modelLabel(id, displayName ?? null, entryName(profile, id));

let labelFn: { version: number; fn: ModelNameFn } = { version: -1, fn: modelName };
function snapshot(): ModelNameFn {
  // A new function identity per change, so memo deps of callers notice renames.
  if (labelFn.version !== version) labelFn = { version, fn: (id, displayName, profile) => modelName(id, displayName, profile) };
  return labelFn.fn;
}

/** Exported for tests: `useModelName` subscribes the same way. */
export function subscribeModelNames(l: () => void): () => void {
  return subscribe(l);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Loads the profile list (lib/profileSnapshot registers it; it feeds setProfileModelNames). */
let loader: (() => void) | null = null;
export function setProfileNamesLoader(load: () => void): void {
  loader = load;
}

onHostSwitch(() => {
  names = new Map();
  forgetCatalogNames();
  requested = false;
  emit();
});

/** The label function; the first use loads the profile list (cached afterwards). */
export function useModelName(): ModelNameFn {
  useEffect(() => {
    if (requested || !loader) return;
    requested = true;
    loader();
  }, []);
  return useSyncExternalStore(subscribe, snapshot);
}

/** Tooltip for a shown model name: the raw id when the shown text differs from it. */
export function rawIdTitle(id: string | null | undefined, shown: string): string | undefined {
  return id && shown !== id ? id : undefined;
}

/** A model chip's tooltip: just the label (owner 2026-11-18: no alias / raw id on the chips; the model list keeps ids). */
export function modelControlTitle(label: string, _id?: string | null, _shown?: string): string {
  return label;
}

/** Search helper: does `query` (already lower-cased) hit the raw id or the shown name? */
export function modelMatchesQuery(id: string | null | undefined, shown: string, query: string): boolean {
  if (!query) return true;
  return (!!id && id.toLowerCase().includes(query)) || shown.toLowerCase().includes(query);
}
