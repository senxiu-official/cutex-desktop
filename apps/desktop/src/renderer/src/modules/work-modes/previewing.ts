// 构筑 › 预演's state (design §3.3): the form (kept while the page is open, per host and project), the comparison, the
// last result, and the recent events offered as samples. Compute only: a preview sends, starts or reserves nothing.
import { create } from "zustand";
import { hostApi } from "../../lib/hostLists";
import type { Address, Availability, Candidate, Channel, Fence, Policy, PreviewResult, Sample, TrafficRow } from "../../../../shared/workModes";
import type { JobResult } from "../../../../shared/ipc";
import { fenceOf } from "./fence";
import { headOf, preview } from "./store";

export type Compare = "disable" | "draft" | "version";
export interface PreviewForm {
  /** A recent event as the sample (its own facts on the host), else the fields below. */
  eventId: string | null;
  source: string | null;
  target: string | null;
  channel: Channel;
  address: Address;
  category: string;
  tags: string[];
  availability: Availability | null;
  queued: number | null;
  compare: Compare;
  /** Compare against: a saved version, or a draft's loadout id. */
  version: number | null;
  draft: string | null;
}
export const EMPTY_FORM: PreviewForm = {
  eventId: null, source: null, target: null, channel: "delegate", address: "explicit", category: "", tags: [], availability: null, queued: null,
  compare: "disable", version: null, draft: null,
};

/** What a result was computed for: the right-hand column (its words, and where its rules are), and the version in use then. */
export interface PreviewAsked {
  compare: Compare;
  label: string;
  /** The compared saved version, or the draft as it was sent (with its loadout id). */
  version: number | null;
  draft: Policy | null;
  /** The version in use when it was computed (the left-hand column's rules): the host's answer says. */
  active: number | null;
  /** The head it was computed on (the host's answer): any change of it (revision, roster, Director term) retires it. */
  fence: Fence;
}
const seq = new Map<string, number>();
export type PreviewRead = { status: "loading" } | { status: "outdated" } | { status: "ok"; value: PreviewResult; asked: PreviewAsked } | { status: "error"; code: string; message: string };
const key = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
interface State {
  forms: Record<string, PreviewForm>;
  results: Record<string, PreviewRead>;
  events: Record<string, { status: "loading" } | { status: "ok"; rows: TrafficRow[] } | { status: "error"; code: string }>;
  /** An event picked from 流量 (用这条事件预演): offered beside the recent ones, whatever their read says. */
  picked: Record<string, TrafficRow>;
}
export const usePreviewStore = create<State>(() => ({ forms: {}, results: {}, events: {}, picked: {} }));

export const usePreviewForm = (hostId: string, projectId: string): PreviewForm => usePreviewStore((s) => s.forms[key(hostId, projectId)] ?? EMPTY_FORM);
export const usePreviewResult = (hostId: string, projectId: string): PreviewRead | undefined => usePreviewStore((s) => s.results[key(hostId, projectId)]);
export const useRecentEvents = (hostId: string, projectId: string) => usePreviewStore((s) => s.events[key(hostId, projectId)]);
export const usePickedEvent = (hostId: string, projectId: string): TrafficRow | undefined => usePreviewStore((s) => s.picked[key(hostId, projectId)]);

/**
 * The result no longer answers what is shown (the version in use, the compared draft or version changed elsewhere):
 * it goes, with a note to compute again; a request still on its way is dropped too.
 */
export function retirePreview(hostId: string, projectId: string): void {
  const k = key(hostId, projectId);
  seq.set(k, (seq.get(k) ?? 0) + 1);
  usePreviewStore.setState((s) => ({ results: { ...s.results, [k]: { status: "outdated" } } }));
}

/** Change the form: a result (or a request on its way) for the earlier input is dropped — it no longer answers what is shown. */
export function setPreviewForm(hostId: string, projectId: string, patch: Partial<PreviewForm>): void {
  const k = key(hostId, projectId);
  seq.set(k, (seq.get(k) ?? 0) + 1);
  usePreviewStore.setState((s) => {
    const results = { ...s.results };
    delete results[k];
    return { forms: { ...s.forms, [k]: { ...(s.forms[k] ?? EMPTY_FORM), ...patch } }, results };
  });
}

/** The sample the form describes (null: not enough to ask). */
export function sampleOf(form: PreviewForm, host: string): Sample | null {
  if (form.eventId) return { key: "s1", eventId: form.eventId };
  if (!form.source || !form.target) return null;
  const s: Sample = { key: "s1", source: { host, session: form.source }, target: { host, session: form.target }, channel: form.channel, address: form.address };
  if (form.category.trim()) s.category = form.category.trim();
  if (form.tags.length) s.tags = form.tags;
  if (form.availability !== null || form.queued !== null) {
    s.hypothetical = {};
    if (form.availability !== null) s.hypothetical.availability = form.availability;
    if (form.queued !== null) s.hypothetical.queued = form.queued;
  }
  return s;
}

/** The candidate the comparison names (null: not chosen yet). */
export function candidateOf(form: PreviewForm, draftPolicy: Policy | null): Candidate | null {
  if (form.compare === "disable") return "disable";
  if (form.compare === "version") return form.version === null ? null : { version: form.version };
  return draftPolicy ? { draft: draftPolicy } : null;
}

/** Ask the host (the latest ask wins); `asked` is kept with the result (what it answers). */
export async function runPreview(hostId: string, projectId: string, candidate: Candidate, sample: Sample, asked: Omit<PreviewAsked, "active" | "fence">): Promise<void> {
  const k = key(hostId, projectId);
  const mine = (seq.get(k) ?? 0) + 1;
  seq.set(k, mine);
  usePreviewStore.setState((s) => ({ results: { ...s.results, [k]: { status: "loading" } } }));
  const r = await preview(hostId, projectId, candidate, [sample]);
  if (seq.get(k) !== mine) return;
  usePreviewStore.setState((s) => ({ results: { ...s.results, [k]: r.ok ? { status: "ok", value: r.value, asked: { ...asked, active: r.value.head.active, fence: fenceOf(r.value.head) } } : { status: "error", code: r.code, message: r.message } } }));
}

/** The latest events of the project (one page), offered as samples. */
export async function loadRecentEvents(hostId: string, projectId: string): Promise<void> {
  const k = key(hostId, projectId);
  if (!headOf(hostId, projectId)) return;
  usePreviewStore.setState((s) => ({ events: { ...s.events, [k]: { status: "loading" } } }));
  let r: JobResult<{ items: TrafficRow[] }>;
  try {
    r = await hostApi(hostId).workModesTraffic(projectId, { limit: 20 });
  } catch (e) {
    r = { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
  usePreviewStore.setState((s) => ({ events: { ...s.events, [k]: r.ok ? { status: "ok", rows: r.value.items } : { status: "error", code: r.code } } }));
}

/** 流量's 用这条事件预演: the event as the sample, offered in the event list even when it is older than its first page. */
export function previewEvent(hostId: string, projectId: string, row: TrafficRow): void {
  const k = key(hostId, projectId);
  // Kept apart from the recent events' read: a failed or pending read still says so (review r49 G5 P3-5).
  usePreviewStore.setState((s) => ({ picked: { ...s.picked, [k]: row } }));
  setPreviewForm(hostId, projectId, { eventId: row.eventId });
}
