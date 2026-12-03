import type { DesktopApi } from "../../../shared/ipc";
import { queueSteerBusyDetail, queueSteerErrorMessage } from "../../../shared/queueSteer";

/**
 * `?steerbusy=<n>|always|delegation|gone`: the host's answers to 插话 as main words them (fix/steer-autoretry). `n` = busy
 * (409 steer_unavailable · admissionBusy, retryAfterMs 1000) n times, then the insert goes in; `always` = busy throughout
 * (gives up after ~15 s, the message stays queued); `delegation` = a delegation turn (no retry); `gone` = 404
 * queue_item_not_found (already sent / no longer queued). Each attempt is listed in `window.__cutexSteerBusy`.
 */
export function installSteerBusyMock(api: DesktopApi): void {
  const mode = new URLSearchParams(location.search).get("steerbusy");
  if (!mode) return;
  const original = api.queuePromote;
  const counts = new Map<string, number>();
  const trace: { queueId: string; revision: number; attempt: number; answer: string }[] = [];
  (window as unknown as { __cutexSteerBusy: typeof trace }).__cutexSteerBusy = trace;
  const busyTimes = /^\d+$/.test(mode) ? Number(mode) : mode === "always" ? Infinity : 0;
  api.queuePromote = async (...args) => {
    if (!args[3]) return original.apply(api, args);
    const [, queueId, revision] = args;
    const attempt = (counts.get(queueId) ?? 0) + 1;
    counts.set(queueId, attempt);
    await new Promise((r) => setTimeout(r, 150));
    const answer = mode === "delegation" ? "delegationTurn" : mode === "gone" ? "gone" : attempt <= busyTimes ? "admissionBusy" : "steered";
    trace.push({ queueId, revision, attempt, answer });
    if (answer === "admissionBusy") throw new Error(queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000)));
    if (answer === "delegationTurn") throw new Error(queueSteerErrorMessage("delegationTurn"));
    if (answer === "gone") throw new Error(queueSteerErrorMessage("gone"));
    return original.apply(api, args);
  };
}
