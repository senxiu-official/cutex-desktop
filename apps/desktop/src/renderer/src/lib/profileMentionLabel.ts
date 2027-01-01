// What a `[profile: "…", name: "…"]` reference (cutex-client mentions/profileMentions) shows: the profile's name and avatar, looked up by
// ID on the host of the conversation it is written in (the agent's host, never the focused one). The wire keeps the ID
// as the reference — exact across renames, and the receiving agent passes it straight to agent_create, which takes a
// name or an ID — and since 2026-11-24 also the name at insertion (`name`), so the agent can tell which profile is
// meant (owner: an ID-only reference left it guessing). The chip still shows the current name by ID (a rename shows the
// new name). Unresolved (another host offline, a deleted profile): the written name, else a short form of the
// reference, never a whole UUID.
import { useEffect, useState } from "react";
import type { ProfileItem } from "../../../shared/ipc";
import { findMentionProfile as findProfile, shortProfileRef } from "@cutex-desktop/cutex-client/mentions";
import { cachedProfile, cachedProfileList, loadProfileList, loadProfileSnapshot } from "./profileSnapshot";
import { hasModelName } from "./modelDisplay";

/** A chip whose profile is missing reads its host's list again at most this often (many chips, one deleted profile). */
const REREAD_MS = 30_000;
const lastRead = new Map<string, number>();
export function resetMentionProfileReadsForTest(): void { lastRead.clear(); }
export { shortProfileRef };
/** A reference matches a profile by ID first, then by name (cutex-client mentions/profileMentions). */
export const findMentionProfile = (profiles: readonly ProfileItem[] | undefined, ref: string): ProfileItem | null => findProfile(profiles, ref);

/**
 * The profile a chip names, on `hostId` (undefined = the focus host). `settled`: the host's list was read (or failed)
 * at least once since mount, so an unmatched reference is really unknown. One read per chip and reference, deduplicated
 * by profileSnapshot; its result is never a dependency of the effect, so a list that lacks the profile cannot loop.
 */
export function useMentionProfile(hostId: string | null | undefined, ref: string | null): { profile: ProfileItem | null; settled: boolean } {
  const host = hostId ?? undefined;
  const cached = () => (ref ? findMentionProfile(cachedProfileList(host)?.profiles, ref) : null);
  const [state, setState] = useState<{ key: string; profile: ProfileItem | null; settled: boolean }>(() => ({ key: `${host}\n${ref}`, profile: cached(), settled: false }));
  const key = `${host}\n${ref}`;
  const current = state.key === key ? state : { key, profile: cached(), settled: false };
  useEffect(() => {
    if (!ref) return;
    let alive = true;
    const settle = (profile: ProfileItem | null) => { if (alive) setState({ key, profile, settled: true }); };
    const hit = cached();
    const readKey = host ?? "";
    if (hit) { settle(hit); return () => { alive = false; }; }
    if (cachedProfileList(host) && Date.now() - (lastRead.get(readKey) ?? 0) < REREAD_MS) { settle(null); return () => { alive = false; }; }
    lastRead.set(readKey, Date.now());
    try {
      loadProfileList(host).then(list => settle(findMentionProfile(list?.profiles, ref)), () => settle(cached()));
    } catch { settle(cached()); }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { profile: current.profile ?? (ref ? cached() : null), settled: current.settled };
}

/**
 * The catalog name of a referenced model on the referenced profile ("Opus 5.5" for claude-opus-5-5), for a chip whose
 * model has no shown name yet (nothing on this desktop has read that profile's models): its model list is read once
 * (profileSnapshot dedupes and caches it), on the chip's own host. null while unknown — the chip shows the id then.
 */
export function useMentionModelCatalogName(hostId: string | null | undefined, profile: ProfileItem | null, model: string | null): string | null {
  const host = hostId ?? undefined;
  const fromCache = () => (profile && model ? cachedProfile(profile.name, host)?.models?.models.find(m => m.id === model)?.displayName?.trim() || null : null);
  const [, setRead] = useState(0);
  const named = !!profile && !!model && (!!profile.modelDisplayNames?.[model]?.trim() || hasModelName(model, profile.id));
  const cached = fromCache();
  useEffect(() => {
    if (!profile || !model || named || cached || cachedProfile(profile.name, host)) return;
    let alive = true;
    try {
      loadProfileSnapshot(profile, host).then(() => { if (alive) setRead(n => n + 1); }, () => {});
    } catch { /* no host to read from */ }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, profile?.id, model, named]);
  return cached;
}
