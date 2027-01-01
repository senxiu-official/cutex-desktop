// 升级这些智能体 on the Antigravity / Kimi / DSH runtime cards (cutex r329 acp-runtime-repin; shared/acpRepin.ts):
// read each agent's view, move the ones cutex offers an upgrade to the selected component, and move them back for 撤销.
// One run per host and runtime at a time; cutex itself waits for an online agent to go idle before it restarts it.
import { create } from "zustand";
import { apiFor } from "../bridge";
import type { AcpRuntimeView } from "../../../shared/acpRepin";

export interface AcpRepinTarget { sessionId: string; release: string }
export interface AcpRepinMove { sessionId: string; from: string; to: string; outcome: string }
export interface AcpRepinFailure { sessionId: string; code: string }
export interface AcpRepinBatch { moved: AcpRepinMove[]; failed: AcpRepinFailure[] }

export const useAcpRepinStore = create<{ running: Record<string, boolean> }>(() => ({ running: {} }));
const key = (hostId: string, flavor: string) => `${hostId}:${flavor}`;
const setRunning = (k: string, on: boolean) => useAcpRepinStore.setState((s) => ({ running: { ...s.running, [k]: on } }));

/** What an upgrade would do: the agents cutex offers one for (none pending) and every approval-change code they report. */
export async function previewAcpRepin(hostId: string, sessionIds: readonly string[]): Promise<{ targets: AcpRepinTarget[]; approvalChanges: string[]; unreadable: AcpRepinFailure[] }> {
  const targets: AcpRepinTarget[] = [];
  const changes = new Set<string>();
  const unreadable: AcpRepinFailure[] = [];
  for (const id of sessionIds) {
    let view: AcpRuntimeView;
    try { view = await apiFor(hostId).acpRuntime(id); } catch (error) { unreadable.push({ sessionId: id, code: codeOf(error) }); continue; }
    if (!view.upgradeAvailable || !view.selected || view.pending) continue;
    targets.push({ sessionId: id, release: view.selected.release });
    for (const c of view.selected.approvalChanges ?? []) changes.add(c);
  }
  return { targets, approvalChanges: [...changes], unreadable };
}

/** Moves each agent to its target (a fresh requestId per attempt); refusals come back with cutex's raw code. */
export async function runAcpRepin(hostId: string, flavor: string, targets: readonly AcpRepinTarget[]): Promise<AcpRepinBatch> {
  const k = key(hostId, flavor);
  setRunning(k, true);
  const moved: AcpRepinMove[] = [];
  const failed: AcpRepinFailure[] = [];
  try {
    for (const t of targets) {
      try {
        const r = await apiFor(hostId).repinAcpRuntime(t.sessionId, t.release, newRequestId());
        if (!r.ok) { failed.push({ sessionId: t.sessionId, code: r.error.code }); continue; }
        const { outcome, previous, target } = r.done.result;
        if (outcome !== "unchanged") moved.push({ sessionId: t.sessionId, from: previous, to: target, outcome });
      } catch (error) {
        failed.push({ sessionId: t.sessionId, code: codeOf(error) });
      }
    }
  } finally {
    setRunning(k, false);
  }
  return { moved, failed };
}

export function acpRepinRunning(s: { running: Record<string, boolean> }, hostId: string, flavor: string): boolean {
  return !!s.running[key(hostId, flavor)];
}

function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `repin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function codeOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return /\b([a-z]+(?:_[a-z0-9]+)+)\b/.exec(text)?.[1] ?? text.slice(0, 80);
}

/** How a deferred move ended: on the target, or cutex's failure code (with its rollback / cause code when sent). */
export interface AcpRepinSettled { done: string[]; failed: { sessionId: string; code: string; rollbackCode: string | null; causeCode: string | null }[] }

/** Runtime pages open (RuntimeCards); the tracker polls while one is, or while its toast is still showing. */
let openPages = 0;
export function acpRepinPageOpen(): () => void {
  openPages += 1;
  return () => { openPages -= 1; };
}

export const ACP_REPIN_POLL_MS = 3000;
const ACP_REPIN_TRACK_MAX_MS = 15 * 60_000;

/**
 * Follows agents whose move was deferred (cutex waits for idle, restarts, maybe rolls back): GET acp-runtime every few
 * seconds until each has no pending state, then reports once. Polls only while a runtime page is open or for
 * `toastMs` after the start (the toast is up); a pause resumes when a page opens again. Gives up after 15 minutes.
 */
export function trackAcpRepin(hostId: string, moves: readonly AcpRepinMove[], onSettled: (s: AcpRepinSettled) => void, toastMs = 7000): () => void {
  const left = new Map(moves.filter((m) => m.outcome === "deferred").map((m) => [m.sessionId, m.to]));
  const settled: AcpRepinSettled = { done: [], failed: [] };
  if (!left.size) return () => {};
  const started = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = async () => {
    if (stopped) return;
    const visible = openPages > 0 || Date.now() - started < toastMs;
    if (visible) {
      for (const [id, to] of [...left]) {
        let view: AcpRuntimeView;
        try { view = await apiFor(hostId).acpRuntime(id); } catch { continue; }
        const p = view.pending;
        if (p?.state === "failed") {
          left.delete(id);
          settled.failed.push({ sessionId: id, code: p.error?.code ?? "failed", rollbackCode: p.error?.rollbackCode ?? null, causeCode: p.error?.causeCode ?? null });
        } else if (!p) {
          left.delete(id);
          if (view.current.release === to) settled.done.push(id);
          else settled.failed.push({ sessionId: id, code: "acp_runtime_changed", rollbackCode: null, causeCode: null });
        }
      }
    }
    if (!left.size) { stopped = true; onSettled(settled); return; }
    if (Date.now() - started > ACP_REPIN_TRACK_MAX_MS) { stopped = true; return; }
    timer = setTimeout(() => void tick(), ACP_REPIN_POLL_MS);
  };
  timer = setTimeout(() => void tick(), ACP_REPIN_POLL_MS);
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
