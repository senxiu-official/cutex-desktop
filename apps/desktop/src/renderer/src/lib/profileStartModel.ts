// The model a new agent of a Profile starts with, and the Profile's model list for a picker (开始使用 第 3 步, 新建项目's
// new Director). Shared by modules/start and modules/projects.
import { useEffect, useState } from "react";
import type { ProfileItem, ProfileModelsView } from "../../../shared/ipc";
import { apiFor } from "../bridge";
import { onHostReset } from "./hostSwitch";

/**
 * The model a new agent of this Profile starts with when the request names none: its default variant's model, else the
 * Profile's. null = cutex has to be told one (a freshly signed-in Codex Profile, a custom endpoint left empty), or it
 * refuses the create (`profile_model_unset`; older cutex `unsupported_profile: effective selected model missing`).
 */
export function startModelOf(profile: Pick<ProfileItem, "model" | "runtimeVariants" | "defaultVariant">): string | null {
  const variant = profile.runtimeVariants?.find((v) => v.id === profile.defaultVariant) ?? (profile.runtimeVariants?.length === 1 ? profile.runtimeVariants[0] : undefined);
  return variant?.defaults?.model?.trim() || profile.model?.trim() || null;
}

// Share the read and the optional discovery only while a picker for this account is mounted.
interface Catalog {
  host: string;
  users: number;
  failed?: boolean;
  result: Promise<string[] | null>;
}
const catalogs = new Map<string, Catalog>();
onHostReset((host) => {
  for (const [key, entry] of catalogs) if (entry.host === host) catalogs.delete(key);
});

async function readModels(host: string, name: string, active: () => boolean): Promise<string[] | null> {
  const ids = (v: ProfileModelsView) => v.models.filter((m) => m.visibility !== "hide" && !m.hidden).map((m) => m.id);
  try {
    const api = apiFor(host);
    const view = await api.profileModels(name);
    const list = ids(view);
    // Discovery applies its results on the host. Don't start it for abandoned or replaced pickers.
    if (!list.length && view.discoverySupported !== false && active()) return ids(await api.discoverModels(name));
    return list;
  } catch {
    return null; // Allow a later picker to retry. The current field accepts a typed name.
  }
}

/** A Profile's model list on hostId (its catalog; read from the provider once when empty). null = still reading. */
export function useProfileModels(hostId: string, profile: ProfileItem | null, wanted: boolean): string[] | null {
  const [models, setModels] = useState<{ key: string; ids: string[] } | null>(null);
  const [epoch, reset] = useState(0);
  const name = profile?.name ?? null;
  const key = JSON.stringify([hostId, profile?.id, name]);
  useEffect(() => {
    setModels(null);
    if (!wanted || !name) return;
    let live = true;
    let entry = catalogs.get(key);
    const active = () => catalogs.get(key) === entry && !!entry?.users;
    if (!entry || entry.failed) {
      entry = { host: hostId, users: 0, result: readModels(hostId, name, active) };
      catalogs.set(key, entry);
    }
    entry.users++;
    const off = onHostReset((host) => { if (hostId === host) reset((n) => n + 1); });
    void entry.result.then((ids) => {
      if (ids === null) entry.failed = true;
      if (live && active()) setModels({ key, ids: ids ?? [] });
    });
    return () => {
      off();
      live = false;
      entry.users--;
      // StrictMode and rows switching accounts can reattach in this same effect flush.
      queueMicrotask(() => { if (!entry.users && catalogs.get(key) === entry) catalogs.delete(key); });
    };
  }, [wanted, name, hostId, key, epoch]);
  return wanted && models?.key === key ? models.ids : null;
}
