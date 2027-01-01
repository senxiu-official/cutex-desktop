import { agentPauseSource, agentPauseSourceCode, type AgentPause } from "../../../shared/agentPause";
import { isQuotaGuardPause } from "../../../shared/quotaGuard";
import type { MessageKey, useI18n } from "../i18n";
import { turnRunning } from "../../../shared/projectPause";
import { acpRuntimeOf } from "./acpRuntimes";
type I18n = ReturnType<typeof useI18n>;

/**
 * When a pause takes effect (owner 2026-12-26, 「暂停」 must not read as immediate): `now` — no turn running (idle or
 * offline); `beforeTool` — the running turn stops before its next tool call; `afterTurn` — it stops when the turn
 * ends; `unknown` — a turn is running and the runtime has not said which. An ACP runtime (DSH, Kimi, Gemini) has no
 * tool gate (cutex tool_gate.rs), so it is known to stop at the turn end. Pure (tests).
 */
export type AgentPauseTiming = "now" | "beforeTool" | "afterTurn" | "unknown";
export function agentPauseTimingOf(resource: unknown, toolGate: boolean | undefined, at?: AgentPause["at"]): AgentPauseTiming {
  if (!turnRunning(resource)) return "now";
  if (at === "toolBoundary" || toolGate === true) return "beforeTool";
  if (at === "turnEnd" || toolGate === false) return "afterTurn";
  const r = resource as { native?: { schema?: { protocol?: unknown } }; runtime?: { backend?: unknown } } | null;
  return acpRuntimeOf({ protocol: r?.native?.schema?.protocol, backend: r?.runtime?.backend }) ? "afterTurn" : "unknown";
}

/** The words of 暂停{{agent}} for its timing: the menu row / button label and its hover. */
export function agentPauseWords(timing: AgentPauseTiming): { label: MessageKey; hint: MessageKey } {
  return timing === "beforeTool" ? { label: "agentPause.pauseBeforeTool", hint: "agentPause.pauseHintToolGate" }
    : timing === "afterTurn" ? { label: "agentPause.pauseAfterTurn", hint: "agentPause.pauseHintAfterTurn" }
    : timing === "now" ? { label: "agentPause.pause", hint: "agentPause.pauseHintNow" }
    : { label: "agentPause.pause", hint: "agentPause.pauseHint" };
}

/** The words while the pause is on its way (phase `pausing`): the tag, its hover and the queue row. */
export function agentPausingWords(timing: AgentPauseTiming): { tag: MessageKey; hint: MessageKey; section: MessageKey } {
  return timing === "beforeTool" ? { tag: "agentPause.tag.pausingBeforeTool", hint: "agentPause.tagHint.toolBoundary", section: "agentPause.section.pausingBeforeTool" }
    : timing === "afterTurn" ? { tag: "agentPause.tag.pausingAfterTurn", hint: "agentPause.tagHint.pausing", section: "agentPause.section.pausing" }
    : timing === "now" ? { tag: "agentPause.tag.pausing", hint: "agentPause.tagHint.pausingNow", section: "agentPause.section.pausingNow" }
    : { tag: "agentPause.tag.pausingUnknown", hint: "agentPause.tagHint.pausingUnknown", section: "agentPause.section.pausingUnknown" };
}

const relativeFormats = new Map<I18n["locale"], Intl.RelativeTimeFormat>();
function heldSinceTime(since: string, now: number, locale: I18n["locale"]): string {
  let format = relativeFormats.get(locale);
  if (!format) { format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }); relativeFormats.set(locale, format); }
  const seconds = Math.max(0, (now - Date.parse(since)) / 1000);
  const [unit, span] = seconds >= 86400 ? ["day", 86400] as const : seconds >= 3600 ? ["hour", 3600] as const : seconds >= 60 ? ["minute", 60] as const : ["second", 1] as const;
  return format.format(-Math.floor(seconds / span), unit);
}

/**
 * A pause while the runtime is not online (delivery-queue incident 2026-12-26; wording per backend review r48-review-s):
 * it is in effect from the moment it was asked and still holds the agent once it comes online, so nobody may read it as
 * running. `offline` — 已暂停 · 离线; `starting` — the runtime is starting (cutex `starting`, or 启动运行时 from this
 * desktop not yet answered, lib/runtimeStart): 已暂停 · 启动中; `other` — any other status (a failed start's `error`, a newer host's code):
 * plain 已暂停, not 离线 (Director 2026-12-26). Null when there is no pause or the runtime is online. Pure (tests).
 */
export type PausedRuntime = "offline" | "starting" | "other";
export function pausedRuntimeOf(resource: unknown, pause: AgentPause | null, startingHere = false): PausedRuntime | null {
  if (!pause) return null;
  const status = (resource as { runtime?: { status?: unknown } } | null | undefined)?.runtime?.status;
  if (typeof status !== "string" || status === "online") return null;
  return startingHere || status === "starting" ? "starting" : status === "offline" ? "offline" : "other";
}

/** Who placed the pause (shared/agentPause agentPauseSource), in words: 你 / 系统 / the Director or 个人助理 by name. */
export function agentPauseRequester(pause: AgentPause, t: I18n["t"], nameOf: (sessionId: string) => string | null): string {
  const name = pause.byCutexSessionId ? nameOf(pause.byCutexSessionId) ?? pause.byCutexSessionId : null;
  switch (agentPauseSource(pause)) {
    case "director": return t("agentPause.who.director", { name: name ?? "" });
    case "assistant": return name ? t("agentPause.who.assistant", { name }) : t("agentPause.who.assistantUnnamed");
    case "system": return isQuotaGuardPause(pause) ? t("quotaGuard.who") : t("agentPause.who.system");
    // agentPauseRequestedLine gives maintenance its own sentence; the word alone is for other callers.
    case "maintenance": return t("agentPause.who.maintenance");
    default: return t("agentPause.who.owner");
  }
}

/** A `system` pause's 来源代码 line for the hover (e.g. quota-guard), else "". */
export function agentPauseSourceLine(pause: AgentPause | null, t: I18n["t"]): string {
  // The quota guard has its own words (lib/quotaGuard useQuotaGuardPauseWords).
  const code = pause && !isQuotaGuardPause(pause) ? agentPauseSourceCode(pause) : null;
  return code ? t("agentPause.sourceCode", { code }) : "";
}

const dateFormats = new Map<I18n["locale"], Intl.DateTimeFormat>();
function requestedTime(requestedAt: unknown, locale: I18n["locale"], now: number) {
  if (typeof requestedAt !== "string") return null;
  const at = Date.parse(requestedAt);
  if (!Number.isFinite(at)) return null;
  let format = dateFormats.get(locale);
  if (!format) { format = new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); dateFormats.set(locale, format); }
  return { time: format.format(at), ago: heldSinceTime(requestedAt, now, locale) };
}

export function maintenanceRequestedLine(requestedAt: unknown, t: I18n["t"], locale: I18n["locale"], now: number): string {
  const when = requestedTime(requestedAt, locale, now);
  return when ? t("agentPause.requestedLineMaintenance", when) : t("agentPause.requestedMaintenance");
}

/**
 * 「{who}于 {time}（{ago}）暂停」: who asked and when (the original request time, not when it settled); a maintenance
 * pause has its own sentence: 「维护期间暂停 · {time}（{ago}）」.
 */
export function agentPauseRequestedLine(pause: AgentPause, t: I18n["t"], locale: I18n["locale"], now: number, nameOf: (sessionId: string) => string | null): string {
  if (agentPauseSource(pause) === "maintenance") return maintenanceRequestedLine(pause.requestedAt, t, locale, now);
  const when = requestedTime(pause.requestedAt, locale, now);
  const who = agentPauseRequester(pause, t, nameOf);
  return when ? t("agentPause.requestedLine", { who, ...when }) : t("agentPause.requestedBy", { who });
}

/** Older runtimes may report held calls without runtime.pausedAtTool. */
export function agentHeldCallHint(pause: AgentPause, t: I18n["t"], locale: I18n["locale"], now: number): string {
  const first = pause.held?.[0];
  if (!first) return "";
  return t("agentPause.beforeTool", { tool: first.tool })
    + (first.agentId ? t("agentPause.heldSubagent") : "")
    + (pause.held!.length > 1 ? t("agentPause.heldCount", { n: pause.held!.length }) : "")
    + "\n" + t("agentPause.heldSince", { time: heldSinceTime(first.since, now, locale) });
}

/**
 * Only daemon-reported held calls produce a tool-boundary reason. `guard`: a quota guard pause's lines (lib/quotaGuard
 * useQuotaGuardPauseWords), shown instead of 由系统暂停 / 来源代码.
 */
export function agentPauseHint(pause: AgentPause | null, t: I18n["t"], locale: I18n["locale"], now: number, pauserName?: string | null, timing?: AgentPauseTiming, guard?: readonly string[] | null): string {
  if (!pause) return "";
  const hint = pause.phase === "pausing" ? t(agentPausingWords(timing ?? (pause.at === "toolBoundary" ? "beforeTool" : "afterTurn")).hint)
    : agentHeldCallHint(pause, t, locale, now) || t("agentPause.tagHint.paused");
  const source = agentPauseSource(pause);
  if (source === "director") return `${hint}\n${t("agentPause.byDirector", { name: pauserName ?? pause.byCutexSessionId ?? "" })}`;
  if (source === "assistant") return `${hint}\n${t("agentPause.requestedBy", { who: agentPauseRequester(pause, t, () => pauserName ?? null) })}`;
  if (source === "system" && isQuotaGuardPause(pause)) return [hint, ...(guard?.length ? guard : [t("quotaGuard.pause.lineUnknown")])].join("\n");
  if (source === "system") return [hint, t("agentPause.bySystem"), agentPauseSourceLine(pause, t)].join("\n");
  return hint;
}
