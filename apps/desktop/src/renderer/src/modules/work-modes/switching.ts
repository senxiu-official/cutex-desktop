// Switching the loadout in use (owner-approved design §4): the switch is picked (the page's 切换 menu, the title bar
// chip, or 恢复这一版 in history), its effect is computed in place (an empty-sample preview), a second click runs it,
// then a toast offers 撤销 — which puts back what was in use before (the earlier revision again, or off). Sealed items
// are never released by undo: they stay in the isolation list. A pick made from the title bar opens the page with the
// pick waiting there.
// The effect belongs to the head it was computed on (revision, roster, Director term): the switch runs only with a
// computed effect, fenced with that head; when the head moves, the effect is computed again before it can run. 撤销 is a
// token of that one switch: fenced with what the switch left (fence.ts afterOwnWrite), void once anything moved.
import { create } from "zustand";
import { translate } from "../../i18n";
import { showShelfToast } from "../../lib/shelves";
import { offerUndo } from "../../lib/undoToast";
import { services } from "../app";
import { useApp } from "../../store";
import type { Change, Fence, Head, Impact, WorkModesChangeResult } from "../../../../shared/workModes";
import type { JobResult } from "../../../../shared/ipc";
import { CONFLICT_CODES } from "./codes";
import { workModesErrorText } from "./errors";
import { WORK_MODES_TAB } from "./ids";
import { afterOwnWrite, fenceOf, sameFence } from "./fence";
import { undoChange } from "./model";
import { change, confirmedHead, headOf, preview } from "./store";

export { sameFence };

/** A switch waiting for its second click: enable a saved revision, or turn off. */
export type PendingSwitch = { kind: "enable"; version: number; name: string } | { kind: "disable" };
/** The computed effect, with the head it was computed on: its fence and what was in use then. */
export type ImpactRead = { status: "loading" } | { status: "ok"; impact: Impact; fence: Fence; active: number | null } | { status: "error"; code: string; message: string };
/**
 * What a switch write is for (kept with a lost reply, finished when its replay is answered): the pick, what was in use
 * before it, and the fence it was sent with (its 撤销 is fenced with what that leaves).
 */
export interface SwitchIntent { kind: "switch"; pick: PendingSwitch; before: number | null; fence: Fence }

const key = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
interface SwitchState { pending: Record<string, PendingSwitch>; impact: Record<string, ImpactRead> }
export const useSwitchStore = create<SwitchState>(() => ({ pending: {}, impact: {} }));

export const usePendingSwitch = (hostId: string, projectId: string): PendingSwitch | undefined => useSwitchStore((s) => s.pending[key(hostId, projectId)]);
export const useImpact = (hostId: string, projectId: string): ImpactRead | undefined => useSwitchStore((s) => s.impact[key(hostId, projectId)]);

const seq = new Map<string, number>();

/** Pick a switch: it waits for confirmation and its effect is computed now against the latest head (the latest pick wins). */
export async function pickSwitch(hostId: string, projectId: string, pick: PendingSwitch): Promise<void> {
  const k = key(hostId, projectId);
  const mine = (seq.get(k) ?? 0) + 1;
  seq.set(k, mine);
  useSwitchStore.setState((s) => ({ pending: { ...s.pending, [k]: pick }, impact: { ...s.impact, [k]: { status: "loading" } } }));
  const r = await preview(hostId, projectId, pick.kind === "disable" ? "disable" : { version: pick.version }, []);
  if (seq.get(k) !== mine) return;
  useSwitchStore.setState((s) => ({
    impact: { ...s.impact, [k]: r.ok ? { status: "ok", impact: r.value.impact, fence: fenceOf(r.value.head), active: r.value.head.active } : { status: "error", code: r.code, message: r.message } },
  }));
}

export function cancelSwitch(hostId: string, projectId: string): void {
  const k = key(hostId, projectId);
  seq.set(k, (seq.get(k) ?? 0) + 1);
  useSwitchStore.setState((s) => {
    const pending = { ...s.pending }, impact = { ...s.impact };
    delete pending[k];
    delete impact[k];
    return { pending, impact };
  });
}

/** Pick from outside the page (the title bar): open 项目 › 构筑 with the pick waiting there. */
export function pickFromChip(hostId: string, projectId: string, pick: PendingSwitch): void {
  void pickSwitch(hostId, projectId, pick);
  const focus = useApp.getState().hosts?.active ?? "local";
  services.ui.openPage("projects.page", { project: projectId, tab: WORK_MODES_TAB, ...(hostId === focus ? {} : { host: hostId }) });
}

/** Whether the waiting switch may run now: its effect is computed and still for the latest head. */
export function switchReady(impact: ImpactRead | undefined, hostId: string, projectId: string): impact is Extract<ImpactRead, { status: "ok" }> {
  const head = headOf(hostId, projectId);
  return impact?.status === "ok" && !!head && sameFence(impact.fence, fenceOf(head));
}

/**
 * Run the waiting switch, fenced with the head its effect was computed on; on success offer 撤销 (back to what was in
 * use). Refused here (`impact_not_ready`) without a computed, current effect. The host's refusal is returned.
 */
export async function runSwitch(hostId: string, projectId: string): Promise<JobResult<WorkModesChangeResult>> {
  const k = key(hostId, projectId);
  const pick = useSwitchStore.getState().pending[k];
  const impact = useSwitchStore.getState().impact[k];
  if (!pick) return { ok: false, code: "not_loaded", message: "not_loaded" };
  if (!switchReady(impact, hostId, projectId)) return { ok: false, code: "impact_not_ready", message: "the effect is not computed for the current state" };
  const what: Change = pick.kind === "disable" ? "disable" : { activate: { version: pick.version } };
  const intent: SwitchIntent = { kind: "switch", pick, before: impact.active, fence: impact.fence };
  const r = await change(hostId, projectId, what, { fence: impact.fence, intent });
  if (!r.ok) return r;
  finishSwitch(hostId, projectId, intent, r.value);
  return r;
}

/** A switch the host answered (now, or on a replay): the confirmation closes and 撤销 is offered. */
export function finishSwitch(hostId: string, projectId: string, intent: SwitchIntent, result: WorkModesChangeResult): void {
  cancelSwitch(hostId, projectId);
  offerSwitchUndo(hostId, projectId, intent, result);
}

/** Whether `head` is still exactly what a write fenced with `left` (afterOwnWrite) left. */
const stillLeft = (head: Head | null | undefined, left: Fence): boolean => !!head && sameFence(fenceOf(head), left);

/**
 * The toast after a switch. 撤销 is a token of that one switch: it puts back `intent.before`, fenced with what the switch
 * left (its own fence with the receipt's revision: afterOwnWrite). When its answer or the read after it already shows
 * anything else — another revision, member roster or Director term (someone else wrote after it, as a replay often
 * finds) — no 撤销 is offered and the toast says what is in use now. A 撤销 clicked after the project moved is void: it
 * sends nothing and says so.
 */
export function offerSwitchUndo(hostId: string, projectId: string, intent: SwitchIntent, result: WorkModesChangeResult): void {
  const { pick, before } = intent;
  const done = pick.kind === "disable" ? translate("work-modes.undo.disabled") : translate("work-modes.undo.enabled", { name: pick.name, version: pick.version });
  const left = afterOwnWrite(intent.fence, result.receipt);
  const now = headOf(hostId, projectId);
  if (!stillLeft(result.head, left) || (now && !stillLeft(now, left))) {
    // What is in use now: only as the read after the answer confirms it.
    const shown = confirmedHead(hostId, projectId);
    if (!shown) return showShelfToast(translate("work-modes.undo.supersededUnknown", { done }));
    const state = shown.active === null ? translate("work-modes.undo.nowOff") : translate("work-modes.undo.nowOn", { name: shown.activeName ?? "", version: shown.active });
    showShelfToast(translate("work-modes.undo.superseded", { done, now: state }));
    return;
  }
  const undo = undoChange(before, result.receipt.active);
  if (!undo) return;
  offerUndo(`${done} ${translate("work-modes.undo.note")}`, async () => {
    if (!stillLeft(headOf(hostId, projectId), left)) throw new Error(translate("work-modes.undo.moved"));
    const u = await change(hostId, projectId, undo, { fence: left });
    if (!u.ok) throw new Error(CONFLICT_CODES.has(u.code) ? translate("work-modes.undo.moved") : workModesErrorText(translate, u.message, u.code));
  });
}
