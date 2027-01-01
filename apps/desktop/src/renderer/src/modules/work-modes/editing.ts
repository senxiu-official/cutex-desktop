// What 项目 › 构筑 edits (G2): the saved version shown in 规则, its loadout's draft if there is one, whether it may be
// edited here and why not, and the host's last validation refusal for that loadout. Shared by the page's draft bar and
// the rules view; reads come from the store (one read per version).
import { create } from "zustand";
import type { Head, Policy, Saved } from "../../../../shared/workModes";
import { snapshotOf, useDraft, type Draft } from "./drafts";
import type { Invalid } from "./edit";
import { savedPolicy, writable } from "./model";
import { useDetail, useUncertain, type Read } from "./store";
import type { WorkModesDetail } from "../../../../shared/workModes";

export interface Editing {
  revision: number | null;
  detail: Read<WorkModesDetail> | undefined;
  /** The saved version's policy (null while loading, unread or not a save). */
  saved: Policy | null;
  draft: Draft | undefined;
  /** What the rules view shows: the draft, else the saved version. */
  policy: Policy | null;
  /** Why it cannot be edited here (null: it can). */
  blocked: "foreign" | "stale" | "unread" | "uncertain" | "loading" | null;
  /** The newest saved version of this loadout (for a draft started from an older one). */
  newest: number | null;
}

export function useEditing(hostId: string, projectId: string, head: Head, saved: readonly Saved[], revision: number | null, readFailed = false): Editing {
  const detail = useDetail(hostId, projectId, revision);
  const uncertain = useUncertain(hostId, projectId);
  const policy = savedPolicy(detail?.value?.command ?? null);
  const draft = useDraft(hostId, projectId, policy?.id ?? null);
  const unread = (detail?.value?.unread.length ?? 0) > 0;
  const blocked = !writable(head) ? "foreign" : readFailed ? "stale" : unread ? "unread" : uncertain ? "uncertain" : !policy ? "loading" : null;
  return { revision, detail, saved: policy, draft, policy: draft?.policy ?? policy, blocked, newest: saved.find((s) => s.id === policy?.id)?.version ?? null };
}

const ikey = (hostId: string, projectId: string) => `${hostId}
${projectId}`;
type Held = Invalid & { loadout: string; submitted: string };
export const useInvalidStore = create<{ invalid: Record<string, Held> }>(() => ({ invalid: {} }));
/** The host's last validation refusal for this policy — only while the policy is still exactly what was submitted. */
export const useInvalid = (hostId: string, projectId: string, policy: Policy | null): Invalid | undefined => {
  const v = useInvalidStore((s) => s.invalid[ikey(hostId, projectId)]);
  return v && policy && v.loadout === policy.id && v.submitted === snapshotOf(policy) ? v : undefined;
};
/** Keep (or clear, null) the refusal of the submitted policy `submitted` (snapshotOf). */
export function setInvalid(hostId: string, projectId: string, loadout: string, invalid: Invalid | null, submitted = ""): void {
  useInvalidStore.setState((s) => {
    const next = { ...s.invalid };
    if (invalid) next[ikey(hostId, projectId)] = { ...invalid, loadout, submitted }; else delete next[ikey(hostId, projectId)];
    return { invalid: next };
  });
}
