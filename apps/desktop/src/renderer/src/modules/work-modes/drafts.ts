// 构筑's drafts (owner-approved design §2): every edit goes into a draft kept on this device per (host, project,
// loadout id) — it survives leaving the page and restarting — until 保存 / 保存并启用 sends it, or 放弃 drops it
// (with 撤销). The host never sees a draft; a draft whose stored copy no longer reads as a policy is dropped.
// - Each draft is stored under its own key, so windows editing different loadouts never overwrite each other; another
//   window's change arrives through the storage event.
// - A save settles the draft against what it submitted: unchanged since → dropped; edited while the save was on its
//   way → kept, now based on the revision the save made.
import { create } from "zustand";
import { ownerWindowOf } from "../../lib/ownerWindow";
import { readPolicy, type Policy } from "../../../../shared/workModes";

export interface Draft {
  /** The saved revision the draft started from (null: a loadout not saved yet). */
  base: number | null;
  policy: Policy;
  /** When it was last edited (ms). */
  at: number;
}

const PREFIX = "cutex.workModes.draft.v1:";
const dkey = (hostId: string, projectId: string, id: string) => `${hostId}\n${projectId}\n${id}`;
const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

/** A stored draft as this version reads it whole (a field it cannot read would be lost on save: dropped instead). */
function readDraft(raw: string | null): Draft | null {
  try {
    const v = raw ? (JSON.parse(raw) as { base?: unknown; policy?: unknown; at?: unknown }) : null;
    const read = readPolicy(v?.policy);
    if (!v || !read || read.unread.length) return null;
    const base = typeof v.base === "number" && Number.isInteger(v.base) && v.base > 0 ? v.base : null;
    return { base, policy: read.policy, at: typeof v.at === "number" ? v.at : 0 };
  } catch {
    return null;
  }
}

function load(): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  const s = storage();
  if (!s) return out;
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const d = readDraft(s.getItem(k));
      if (d) out[k.slice(PREFIX.length)] = d;
    }
  } catch {
    // Storage unavailable: no stored drafts.
  }
  return out;
}

function persist(key: string, draft: Draft | undefined): void {
  try {
    const s = storage();
    if (!s) return;
    if (draft) s.setItem(PREFIX + key, JSON.stringify(draft));
    else s.removeItem(PREFIX + key);
  } catch {
    // Storage full or unavailable: the draft stays for this session.
  }
}

export const useDraftStore = create<{ drafts: Record<string, Draft> }>(() => ({ drafts: load() }));
// Every change of a draft slot (an edit, a save, a discard, another window's write) bumps its generation: a discard's
// 撤销 token is good only while its slot has not changed since.
const generations = new Map<string, number>();
const bump = (key: string) => generations.set(key, (generations.get(key) ?? 0) + 1);
const write = (key: string, draft: Draft | undefined) => {
  bump(key);
  const drafts = { ...useDraftStore.getState().drafts };
  if (draft) drafts[key] = draft; else delete drafts[key];
  useDraftStore.setState({ drafts });
  persist(key, draft);
};

/**
 * Another window changed a draft slot (its storage event). Windows do not see each other's writes at once, so two can
 * write the same slot close together — e.g. 撤销 of a 放弃 here while a new draft was just started there. Every window
 * settles a slot the same way: of the copy that arrived, the one held here and the one in storage, the newest edit
 * (`at`) wins, and storage is written back when it holds an older one. A put-back discarded draft is older than any
 * draft started after the discard, so it never outlives one; all windows and the next start end with the newest.
 * A removal is taken as it comes.
 */
export function takeStorageChange(key: string, newValue: string | null): void {
  bump(key);
  const drafts = { ...useDraftStore.getState().drafts };
  const came = readDraft(newValue);
  if (!came) {
    delete drafts[key];
    useDraftStore.setState({ drafts });
    return;
  }
  const held = drafts[key];
  let stored: Draft | null = null;
  try { stored = readDraft(storage()?.getItem(PREFIX + key) ?? null); } catch { stored = null; }
  const newest = [came, held, stored].reduce<Draft | null>((a, b) => (b && (!a || b.at > a.at) ? b : a), null)!;
  drafts[key] = newest;
  useDraftStore.setState({ drafts });
  if (!stored || JSON.stringify(stored) !== JSON.stringify(newest)) persist(key, newest);
}

// Other renderers' writes reach this renderer's main window (desks drawn here share its storage and never get an event
// for their own writes).
if (typeof window !== "undefined") {
  ownerWindowOf(null).addEventListener("storage", (e) => {
    if (e.key?.startsWith(PREFIX)) takeStorageChange(e.key.slice(PREFIX.length), e.newValue);
  });
}

export const useDraft = (hostId: string, projectId: string, id: string | null): Draft | undefined =>
  useDraftStore((s) => (id === null ? undefined : s.drafts[dkey(hostId, projectId, id)]));
export const draftOf = (hostId: string, projectId: string, id: string): Draft | undefined => useDraftStore.getState().drafts[dkey(hostId, projectId, id)];

/**
 * Edit a loadout: the edit applies to its draft, or to `start` (the saved version shown) when there is none yet. An
 * edit that leaves the draft equal to `start` keeps the draft (0 changes) until it is saved or dropped.
 */
export function editDraft(hostId: string, projectId: string, start: { base: number | null; policy: Policy }, edit: (p: Policy) => Policy): void {
  const key = dkey(hostId, projectId, start.policy.id);
  const cur = useDraftStore.getState().drafts[key];
  const policy = edit(structuredClone(cur?.policy ?? start.policy));
  write(key, { base: cur ? cur.base : start.base, policy, at: Date.now() });
}

/** A discarded draft, to put back by 撤销 while nothing else touched its slot. */
export interface DiscardToken { readonly key: string; readonly draft: Draft; readonly generation: number }

/** 放弃: the draft goes; the token puts it back (restoreDraft). */
export function discardDraft(hostId: string, projectId: string, id: string): DiscardToken | undefined {
  const key = dkey(hostId, projectId, id);
  const cur = useDraftStore.getState().drafts[key];
  if (!cur) return undefined;
  write(key, undefined);
  return { key, draft: cur, generation: generations.get(key) ?? 0 };
}

/**
 * 撤销 after 放弃: put the discarded draft back — only while its slot is as that discard left it. A new draft started
 * since (or another discard, or another window's write) keeps what is there now: refused (false).
 */
export function restoreDraft(token: DiscardToken): boolean {
  if ((generations.get(token.key) ?? 0) !== token.generation || useDraftStore.getState().drafts[token.key]) return false;
  write(token.key, token.draft);
  return true;
}

/** The policy as a save submits it (compared to tell whether the draft changed since). */
export const snapshotOf = (policy: Policy): string => JSON.stringify(policy);

/**
 * A save of `submitted` made `revision`: the draft goes when it is still what was submitted; edited since, it stays,
 * now based on `revision` (its later edits are on top of what was saved). Says which.
 */
export function settleDraft(hostId: string, projectId: string, id: string, submitted: string, revision: number): "dropped" | "kept" {
  const key = dkey(hostId, projectId, id);
  const cur = useDraftStore.getState().drafts[key];
  if (!cur || snapshotOf(cur.policy) === submitted) {
    if (cur) write(key, undefined);
    return "dropped";
  }
  write(key, { ...cur, base: revision });
  return "kept";
}
