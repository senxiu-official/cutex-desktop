import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { SAME_SERVICE_FEATURE, type SwitchCandidates, type SwitchIssue, type SwitchPreview, type SwitchReceipt } from "../../../shared/sameService";
import { featuresOf, hostApi, useApp } from "../store";
import { captureHostAction, onHostReset } from "./hostSwitch";
import { switchCall, uncertainSwitch } from "./sameService";
import { viewKey } from "./viewKey";

interface Operation {
  actionId: string;
  source?: string;
  target?: string;
  receipt?: SwitchReceipt;
  issue?: SwitchIssue;
}

const operations = create<Record<string, Operation>>(() => ({}));
const polling = new Map<string, ReturnType<typeof setTimeout>>();
const ongoing = (row: SwitchReceipt) => row.status === "scheduled" || row.status === "running";
const enabled = (hostId: string) => featuresOf(useApp.getState(), hostId).has(SAME_SERVICE_FEATURE);

function forget(key: string) {
  clearTimeout(polling.get(key));
  polling.delete(key);
  if (!operations.getState()[key]) return;
  const next = { ...operations.getState() };
  delete next[key];
  operations.setState(next, true);
}

/**
 * The last answer per agent and source account: the 切换账号 section takes its shape from it while a fresh read runs (the
 * select stays disabled until that read answers), so opening the quota popover does not grow or shrink it (owner
 * 2026-12-26 「点开这个额度又开始 jitter」; test/quotaPopoverOutline). warmSameServiceTargets fills it before the first open.
 */
const shapes = new Map<string, SwitchCandidates>();
const shapeKey = (key: string, sourceId: string) => `${key}\n${sourceId}`;
const MAX_SHAPES = 128;
function rememberShape(key: string, value: SwitchCandidates) {
  shapes.delete(key);
  shapes.set(key, value);
  if (shapes.size > MAX_SHAPES) shapes.delete(shapes.keys().next().value!);
}

// Share only a simultaneous read of the same revision. After it settles every open still revalidates.
const readTargets = (hostId: string, sessionId: string) => switchCall(() => hostApi(hostId).sameServiceTargets(sessionId));
const reading = new Map<string, { revision: number | undefined; promise: ReturnType<typeof readTargets> }>();
function targets(hostId: string, sessionId: string, key: string, revision: number | undefined) {
  const pending = reading.get(key);
  if (pending && pending.revision === revision) return pending.promise;
  const promise = readTargets(hostId, sessionId);
  reading.set(key, { revision, promise });
  void promise.then(result => {
    if (reading.get(key)?.promise !== promise) return;
    reading.delete(key);
    if (result.ok && enabled(hostId) && (!result.value.sourceProfileId || key === shapeKey(viewKey(hostId, sessionId), result.value.sourceProfileId))) {
      rememberShape(key, result.value);
    }
  });
  return promise;
}

onHostReset(hostId => {
  for (const key of Object.keys(operations.getState())) if (key.startsWith(`${hostId}\n`)) forget(key);
  for (const key of reading.keys()) if (key.startsWith(`${hostId}\n`)) reading.delete(key);
  for (const key of [...shapes.keys()]) if (key.startsWith(`${hostId}\n`)) shapes.delete(key);
});

/** Reads an agent's same-service targets once, before its popover opens (no receipts are tracked here). */
export function warmSameServiceTargets(hostId: string, sessionId: string, sourceId: string, revision?: number): void {
  const key = shapeKey(viewKey(hostId, sessionId), sourceId);
  if (!enabled(hostId)) return;
  const cached = shapes.get(key);
  if (cached) return rememberShape(key, cached);
  void targets(hostId, sessionId, key, revision);
}

async function track(hostId: string, sessionId: string, operation: Operation, previewId?: string) {
  const key = viewKey(hostId, sessionId);
  const { actionId, source, target } = operation;
  const current = captureHostAction(hostId);
  if (!enabled(hostId)) return forget(key);
  clearTimeout(polling.get(key));
  polling.delete(key);
  operations.setState({ [key]: operation });
  const result = await switchCall(() => previewId
    ? hostApi(hostId).submitSameServiceSwitch(sessionId, actionId, previewId)
    : hostApi(hostId).sameServiceReceipt(sessionId, actionId));
  if (!current() || operations.getState()[key] !== operation) return;
  if (!enabled(hostId)) return forget(key);
  if (!result.ok) {
    if (previewId && uncertainSwitch(result)) return track(hostId, sessionId, operation);
    if (previewId || result.code === "profile_switch_action_not_found") {
      operations.setState({ [key]: { ...operation, actionId: "", issue: result } });
    } else operations.setState({ [key]: { ...operation, issue: result } });
    return;
  }
  const receipt = result.value;
  if ((source && receipt.sourceProfileId !== source) || (target && receipt.targetProfileId !== target)) {
    operations.setState({ [key]: { ...operation, issue: { code: "invalid_reply", message: "" } } });
    return;
  }
  const next: Operation = { actionId, source: receipt.sourceProfileId, target: receipt.targetProfileId, receipt };
  operations.setState({ [key]: next });
  if (ongoing(receipt)) {
    polling.set(key, setTimeout(() => {
      if (current() && operations.getState()[key] === next) void track(hostId, sessionId, next);
    }, receipt.status === "scheduled" ? 3000 : 1200));
  } else {
    void useApp.getState().refreshHostSidebar(hostId).catch(() => {});
  }
}

type Read = { scope: string; candidates?: SwitchCandidates; error?: SwitchIssue };
type Review = { scope: string; preview?: SwitchPreview; error?: SwitchIssue };

export function useSameServiceSwitch(hostId: string, sessionId: string, sourceId: string | null, revision: number | undefined) {
  const key = viewKey(hostId, sessionId);
  const operation = operations(state => sourceId ? state[key] : undefined);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<Read>();
  const [review, setReview] = useState<Review>();
  const scope = JSON.stringify([key, sourceId, revision, attempt]);
  const generation = useRef(0);
  const reload = () => setAttempt(value => value + 1);
  const liveRead = sourceId && read?.scope === scope ? read : undefined;
  const liveReview = sourceId && review?.scope === scope ? review : undefined;
  const preview = liveReview?.preview;
  useEffect(() => {
    setReview(undefined);
    if (!sourceId) {
      setRead(undefined);
      if (!enabled(hostId)) forget(key);
      return;
    }
    const current = captureHostAction(hostId);
    const request = ++generation.current;
    const off = onHostReset(host => {
      if (host === hostId) { setRead(undefined); setReview(undefined); reload(); }
    });
    void targets(hostId, sessionId, shapeKey(key, sourceId), revision).then(result => {
      if (!current() || request !== generation.current || !enabled(hostId)) return;
      if (!result.ok) return setRead({ scope, error: result });
      const candidates = result.value;
      const previous = operations.getState()[key];
      if (candidates.activeActionId && previous?.actionId !== candidates.activeActionId) {
        void track(hostId, sessionId, { actionId: candidates.activeActionId });
      } else if (previous?.actionId && previous.issue) {
        void track(hostId, sessionId, { ...previous, issue: undefined });
      }
      if (candidates.sourceProfileId && candidates.sourceProfileId !== sourceId) {
        setRead({ scope, error: { code: "profile_switch_source_unverified", message: "" } });
      } else {
        setRead({ scope, candidates });
      }
    });
    return () => { generation.current++; off(); };
  }, [scope, hostId, sessionId, key, sourceId, revision]);

  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => setReview({ scope, error: { code: "profile_switch_preview_stale", message: "" } }), Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview, scope]);

  const receipt = operation?.receipt;
  const pending = !!operation?.actionId && (!receipt || ongoing(receipt));
  const candidates = liveRead?.candidates;
  const checking = !!sourceId && !liveRead;
  /** The section's shape: this read's answer, else the last one (checking still blocks every action). */
  const known = candidates ?? (sourceId && !liveRead?.error ? shapes.get(shapeKey(key, sourceId)) : undefined);
  const uncertain = !!operation?.actionId && !!operation.issue;
  const blocked = pending || checking || !!liveRead?.error || !!(liveReview && !liveReview.error);
  async function select(targetProfileId: string) {
    if (blocked || !candidates || operations.getState()[key] !== operation || !candidates.targets.some(row => row.profileId === targetProfileId && row.eligible)) return;
    const current = captureHostAction(hostId);
    const request = generation.current;
    const valid = () => current() && request === generation.current && enabled(hostId);
    setReview({ scope });
    if (operation?.actionId && receipt?.status === "failed") {
      await track(hostId, sessionId, { ...operation, receipt: undefined, issue: undefined });
      const checked = operations.getState()[key];
      if (!valid() || !checked?.receipt || checked.receipt.status !== "failed" || checked.issue) {
        if (valid()) setReview(undefined);
        return;
      }
    }
    if (!valid()) return;
    forget(key);
    const result = await switchCall(() => hostApi(hostId).previewSameServiceSwitch(sessionId, targetProfileId, candidates.sessionRevision));
    if (!valid()) return;
    if (!result.ok) setReview({ scope, error: result });
    else if (result.value.sourceProfileId !== sourceId || result.value.targetProfileId !== targetProfileId) {
      setReview({ scope, error: { code: "profile_switch_preview_stale", message: "" } });
    } else setReview({ scope, preview: result.value });
  }
  function confirm() {
    if (!preview || pending || !enabled(hostId) || operations.getState()[key]?.actionId) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) {
      setReview({ scope, error: { code: "profile_switch_preview_stale", message: "" } });
      return;
    }
    setReview(undefined);
    void track(hostId, sessionId, { actionId: crypto.randomUUID(), source: preview.sourceProfileId, target: preview.targetProfileId }, preview.previewId);
  }
  function retry() {
    if (uncertain) void track(hostId, sessionId, { ...operation, issue: undefined });
    else {
      if (operation && !operation.actionId) forget(key);
      reload();
    }
  }
  return {
    candidates, known, checking, blocked, preview, pending, receipt, uncertain, select, confirm, retry,
    preparing: !!liveReview && !preview && !liveReview.error,
    // While re-reading, the last answer's reason too (an old runtime): it is part of the section's shape (review fa81efaca P2-1).
    issue: liveReview?.error ?? operation?.issue ?? liveRead?.error ?? (candidates ?? (checking ? known : undefined))?.reason,
    cancel: () => setReview(undefined),
    clear: () => { if (!pending) forget(key); setReview(undefined); },
  };
}
