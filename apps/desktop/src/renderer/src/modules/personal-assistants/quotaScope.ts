// 权限 → 额度读取 (owner 2026-12-30): whose quota the assistant may read. Kept out of the card's file for Fast Refresh.
import { PA_PROFILE_ACCESS_MAX, PA_PROFILE_EXCLUDED_MAX, type PaAssistant, type PaChange, type PaProfileAccess } from "../../../../shared/personalAssistants";

/** As cutex reads it on a host with `personal-assistants-profile-access-all-v1`: omitted = every local account. */
export function profileAccessOf(a: Pick<PaAssistant, "profileAccess">): PaProfileAccess {
  return a.profileAccess ?? { mode: "all", excludedProfileIds: [] };
}

export function canRead(access: PaProfileAccess, id: string): boolean {
  return access.mode === "all" ? !access.excludedProfileIds.includes(id) : access.profileIds.includes(id);
}

/**
 * The change one tick makes. Every account (the default): the unticked ones are the exclusions, kept even when this
 * list doesn't know them (an account added and unticked elsewhere before the cached list caught up; review P3): only
 * past cutex's 512 do unknown ones go, oldest first. An explicit list: the ticked accounts the host still has (cutex
 * resolves each one when it saves; dropping one only narrows). `null`: the list is full.
 */
export function tickChange(access: PaProfileAccess, id: string, on: boolean, known: readonly string[]): PaChange | null {
  const has = new Set(known);
  if (access.mode === "all") {
    const excluded = access.excludedProfileIds.filter((x) => x !== id);
    if (!on) excluded.push(id);
    let over = excluded.length - PA_PROFILE_EXCLUDED_MAX;
    const kept = over > 0 ? excluded.filter((x) => has.has(x) || x === id || over-- <= 0) : excluded;
    return { kind: "profileAccessAll", excludedProfileIds: kept };
  }
  const ids = access.profileIds.filter((x) => x !== id && has.has(x));
  if (on && ids.length >= PA_PROFILE_ACCESS_MAX) return null;
  return { kind: "profileAccess", policy: { profileIds: on ? [...ids, id] : ids } };
}

/** Back to the default: every local account, accounts added later included. */
export const EVERY_ACCOUNT: PaChange = { kind: "profileAccessAll", excludedProfileIds: [] };
