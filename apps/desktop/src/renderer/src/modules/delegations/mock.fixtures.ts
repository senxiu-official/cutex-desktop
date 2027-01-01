import type { AskHold, AskSummary } from "../../../../shared/ipc";

/** `?bubbles` (owner 2026-11-30): ASK texts as cutex renders them, and Lead revises ask-run twice (v2, v3). */
export const BUBBLES = typeof location !== "undefined" && new URLSearchParams(location.search).has("bubbles");
export const CONT_LEGACY = typeof location !== "undefined" && new URLSearchParams(location.search).get("contallow") === "legacy";
/** delegation-continuation-stall-v1 host (default with `?askcont`): paused (stall / quota) instead of the fixed cap;
 *  `&contstall=0`: an older host that still has the 32-run / 24 h cap (自动继续已到期). Other scenes keep the older host. */
export const CONT_STALL = !CONT_LEGACY && typeof location !== "undefined" && new URLSearchParams(location.search).has("askcont")
  && new URLSearchParams(location.search).get("contstall") !== "0";
/** `?askcont&r357`: an r357 host (delegation-continuation-conditions-v1: tree nodes carry the continuation's facts). */
export const R357 = CONT_STALL && new URLSearchParams(location.search).has("r357");
export const ROUTING_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("routingReviews");
/** `?receipts=off`: a host without peer-delivery-receipts-v1 (records without `crossHost`, today's display). */
export const RECEIPTS = typeof location === "undefined" || new URLSearchParams(location.search).get("receipts") !== "off";
/** `?projectpause` (dev/mockBridge): project cutex-desktop is paused after the turn; 恢复项目 resumes it. */
export const PROJECT_PAUSE = typeof location !== "undefined" && new URLSearchParams(location.search).has("projectpause");
/** `?projectpause=owner` / `=redacted`: who paused it (default: the Director Eva). */
export const PROJECT_PAUSE_BY = typeof location !== "undefined" ? new URLSearchParams(location.search).get("projectpause") : null;
/** `?archiveSlow=8000`: 归档 / 恢复 / 下线 answer after that many ms (a busy host: the archive dialog while it waits). */
export const ARCHIVE_SLOW_MS = typeof location !== "undefined" ? Math.max(0, Number(new URLSearchParams(location.search).get("archiveSlow")) || 0) : 0;
export const digest = `sha256:${"a".repeat(64)}`;

export const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
export const now = () => Date.now() / 1000;

const LEAD = { kind: "agent" as const, cutexSessionId: "lead", cutex_session_id: "lead", name: "Lead" };

export type Party = [id: string, name: string];
export const HELPER: Party = ["helper", "Helper"];
export const MIKA: Party = ["mika", "Mika"];
export const ALDEN: Party = ["alden", "Alden"];
export const REI: Party = ["rei", "Rei"];
export const SORA: Party = ["sora", "Sora"];
export const EVA: Party = ["eva", "Eva"];

export function ask(askId: string, title: string, target: Party, execution: AskSummary["execution"], over: Partial<AskSummary> & { ago?: number; ran?: number; owner?: boolean } = {}): AskSummary {
  const { ago = 900, ran, owner, ...rest } = over;
  const started = ran !== undefined ? iso(ran) : null;
  return {
    askId,
    title,
    requester: owner ? { kind: "owner" } : LEAD,
    target: target[0],
    targetName: target[1],
    projectId: "desktop",
    execution,
    hold: null,
    review: null,
    closed: null,
    queuePosition: null,
    attempts: started ? 1 : 0,
    answerId: null,
    openQuestions: 0,
    ownerQuestions: 0,
    createdAt: iso(ago),
    updatedAt: iso(Math.min(ago, 60)),
    revision: 3,
    attempt: started ? { n: 1, state: execution === "running" ? "running" : "answered", turnId: null, startedAt: started, endedAt: null, model: target[0] === "helper" ? "deepseek-v4-flash" : null, activity: { toolCalls: 0 } } : null,
    closedAt: null,
    ...rest,
  };
}

export const ended = (startedAgo: number, endedAgo: number, extra: Partial<NonNullable<AskSummary["attempt"]>> = {}) => ({ n: 1, state: "answered", startedAt: iso(startedAgo), endedAt: iso(endedAgo), model: "deepseek-v4-flash", activity: { toolCalls: 12 }, ...extra });
export const held = (hold: AskHold): Partial<AskSummary> => ({ hold });
