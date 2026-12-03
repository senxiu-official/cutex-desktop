// Opening and keeping packs (DESIGN.md §4): a pack's files (from a zip, a folder or a built-in) → a checked pack and
// its digest; the store interface installed packs are kept in (the phone: IndexedDB; tests: memory). Pure.
import { packDigest, readThemeZip, unwrapFolder } from "./zip";
import { parseThemePack, ThemeError, type ThemePack } from "./manifest";
import type { ThemeChoice } from "./choice";

export interface OpenedPack {
  pack: ThemePack;
  /** packDigest of all its files (theme.json included). */
  sha256: string;
  /** Every file as it came (what the store keeps, so the digest can be checked again). */
  files: ReadonlyMap<string, Uint8Array>;
}

/** A pack's files (theme.json among them) → checked pack + digest. Throws ThemeError. */
export async function openPackFiles(files: ReadonlyMap<string, Uint8Array>, appVersion = "0"): Promise<OpenedPack> {
  const all = unwrapFolder(new Map(files));
  const json = all.get("theme.json");
  if (!json) throw new ThemeError("missing_file", "theme.json");
  const pack = parseThemePack(new TextDecoder().decode(json), all, appVersion);
  return { pack, sha256: await packDigest(all), files: all };
}

/** A `.cutextheme` / `.zip` file's bytes → checked pack + digest. */
export async function openPackZip(bytes: Uint8Array, appVersion = "0"): Promise<OpenedPack> {
  return openPackFiles(await readThemeZip(bytes), appVersion);
}

export const choiceOf = (o: OpenedPack): ThemeChoice => ({ id: o.pack.manifest.id, version: o.pack.manifest.version ?? null, sha256: o.sha256 });

/** One installed pack as kept. */
export interface StoredPack {
  id: string;
  version: string | null;
  sha256: string;
  name: string | Record<string, string>;
  private: boolean;
  installedAt: number;
  files: Record<string, Uint8Array>;
}

export interface PackStore {
  list(): Promise<Omit<StoredPack, "files">[]>;
  get(id: string): Promise<StoredPack | null>;
  /** Replaces a pack with the same id (a newer version). */
  put(p: StoredPack): Promise<void>;
  delete(id: string): Promise<void>;
}

export const storedPack = (o: OpenedPack, now = Date.now()): StoredPack => ({
  id: o.pack.manifest.id,
  version: o.pack.manifest.version ?? null,
  sha256: o.sha256,
  name: o.pack.manifest.name,
  private: !!o.pack.manifest.private,
  installedAt: now,
  files: Object.fromEntries(o.files),
});

export function memoryPackStore(): PackStore {
  const m = new Map<string, StoredPack>();
  return {
    list: async () => [...m.values()].map(({ files: _f, ...rest }) => rest),
    get: async (id) => m.get(id) ?? null,
    put: async (p) => { m.set(p.id, p); },
    delete: async (id) => { m.delete(id); },
  };
}

/** A stored pack opened again (checked again: the app may be older or stricter than when it was installed). */
export async function openStored(p: StoredPack, appVersion = "0"): Promise<OpenedPack> {
  return openPackFiles(new Map(Object.entries(p.files)), appVersion);
}
