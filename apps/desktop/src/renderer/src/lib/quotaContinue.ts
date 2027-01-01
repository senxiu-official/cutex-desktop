// Quota auto-continue (cutex `claude-quota-auto-continue` / Codex `native-quota-auto-continue`, shared/quotaContinue.ts): cache per
// (host, agent), memory only. Loaded for the open agent (composer strip, the agent page's switch) and read by the agent
// menu's row; `cutex/quotaAutoContinue/changed` on a host's feed replaces the cached view, so the
// strip follows a schedule / cancel / fire without polling.
import { useEffect } from "react";
import { create } from "zustand";
import type { SessionResource } from "@cutex-desktop/protocol";
import { QUOTA_CONTINUE_LAYERS_FEATURE, QUOTA_CONTINUE_RUNTIMES, quotaContinueChangeOf, quotaDefaultsChangeOf, quotaSkipShown, type QuotaContinueResult, type QuotaSkipReason, type QuotaContinueView, type QuotaDefaults, type QuotaDefaultsResult, type QuotaSetting } from "../../../shared/quotaContinue";
export { continueClock } from "../../../shared/quotaContinue";
import { bridge } from "../bridge";
import { translate } from "../i18n";
import { featuresOf, hostApi, useApp } from "../store";
import { runtimeOf } from "./agentList";
import { useClock } from "./time";

interface QuotaCache {
  /** `${hostId}|${sessionId}` → view (absent = not loaded). */
  byKey: Record<string, QuotaContinueView>;
  /** Layered defaults per host (absent = not loaded; null = the host has none). */
  defaults: Record<string, QuotaDefaults | null>;
  /** Skips the owner dismissed in this window ({@link skipKey}). */
  dismissed: Record<string, true>;
}

export const useQuotaCache = create<QuotaCache>(() => ({ byKey: {}, defaults: {}, dismissed: {} }));

/** One skip outcome of one agent (its time tells a later skip apart). */
export const skipKey = (hostId: string, view: QuotaContinueView) => `${hostId}|${view.cutexSessionId}|${view.last?.at ?? ""}`;

/** 知道了 on a skip strip: it stays away until another outcome. */
export function dismissQuotaSkip(hostId: string, view: QuotaContinueView): void {
  useQuotaCache.setState((s) => ({ dismissed: { ...s.dismissed, [skipKey(hostId, view)]: true } }));
}

/**
 * The skip the composer shows now (a recent skip with no reset to wait for, not dismissed), or null. While one could be
 * shown the shared clock re-renders the caller, so it goes away by itself after QUOTA_SKIP_SHOWN_MS; the time
 * is read at render (the clock's own value can lag a skip that just happened).
 */
export function useQuotaSkip(hostId: string, view: QuotaContinueView | null): QuotaSkipReason | null {
  const isDismissed = useQuotaCache((s) => !!view && !!s.dismissed[skipKey(hostId, view)]);
  useClock(!!view && !view.pending && view.last?.result === "skipped" && !isDismissed);
  return view && !isDismissed ? quotaSkipShown(view, Date.now()) : null;
}

/** Whether the composer has a quota strip: a pending continuation, or {@link useQuotaSkip}. */
export function useQuotaStrip(hostId: string, view: QuotaContinueView | null): boolean {
  const skip = useQuotaSkip(hostId, view);
  return !!view?.pending || !!skip;
}

const keyOf = (hostId: string, sessionId: string) => `${hostId}|${sessionId}`;

/** The switch as cutex reports it before anything is stored: on. */
export const DEFAULT_VIEW = (sessionId: string): QuotaContinueView => ({ cutexSessionId: sessionId, enabled: true, pending: null, last: null });

/**
 * Per-key write sequence: every event and PATCH / DELETE answer bumps it; a GET applies its answer
 * only when nothing was written since it started (an older read must not overwrite a newer write).
 */
const seqs = new Map<string, number>();
const seqOf = (key: string) => seqs.get(key) ?? 0;

function put(hostId: string, view: QuotaContinueView): void {
  const key = keyOf(hostId, view.cutexSessionId);
  seqs.set(key, seqOf(key) + 1);
  useQuotaCache.setState((s) => ({ byKey: { ...s.byKey, [keyOf(hostId, view.cutexSessionId)]: view } }));
}

let following = false;
/** Follow the host feeds once (first use). */
function follow(): void {
  if (following || typeof bridge?.on !== "function") return;
  following = true;
  bridge.on("hostEvent", ({ hostId, envelope }) => {
    const change = quotaContinueChangeOf(envelope);
    if (change) put(hostId, change.quotaAutoContinue);
    const defaults = quotaDefaultsChangeOf(envelope);
    if (defaults) {
      putDefaults(hostId, defaults);
      // What the agents get follows the new defaults: read again the agents shown.
      for (const key of Object.keys(useQuotaCache.getState().byKey)) {
        const [host, sessionId] = key.split("|");
        if (host === hostId && sessionId) void loadQuotaContinue(hostId, sessionId);
      }
    }
  });
}

const inflight = new Map<string, Promise<void>>();

export function loadQuotaContinue(hostId: string, sessionId: string): Promise<void> {
  follow();
  const key = keyOf(hostId, sessionId);
  const running = inflight.get(key);
  if (running) return running;
  const started = seqOf(key);
  const run = (async () => {
    try {
      const view = await hostApi(hostId).quotaAutoContinue(sessionId);
      if (view && seqOf(key) === started) put(hostId, view);
    } catch {
      // Keep the last view (the strip just stays as it was).
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, run);
  return run;
}

/** Whether the agent can have it: `runtime` = its runtime has no such capability, `host` = its host's cutex lacks it. */
export function quotaContinueSupport(session: SessionResource, features: ReadonlySet<string>): "ok" | "runtime" | "host" {
  const runtime = runtimeOf(session);
  if (!Object.hasOwn(QUOTA_CONTINUE_RUNTIMES, runtime)) return "runtime";
  return features.has(QUOTA_CONTINUE_RUNTIMES[runtime]!) ? "ok" : "host";
}

/** The agent's runtime and its host's cutex both have quota auto-continue. */
export function quotaContinueApplies(hostId: string, session: SessionResource | null | undefined): boolean {
  return !!session && quotaContinueSupport(session, featuresOf(useApp.getState(), hostId)) === "ok";
}

/** The cached view (default on until loaded) where it applies; null otherwise. */
export function quotaContinueNow(hostId: string, session: SessionResource): QuotaContinueView | null {
  if (!quotaContinueApplies(hostId, session)) return null;
  return useQuotaCache.getState().byKey[keyOf(hostId, session.cutexSessionId)] ?? DEFAULT_VIEW(session.cutexSessionId);
}

/** The agent's view for the composer strip, loaded while mounted (null: not supported / not loaded). */
export function useQuotaContinue(hostId: string, sessionId: string, applies: boolean): QuotaContinueView | null {
  const view = useQuotaCache((s) => (applies ? (s.byKey[keyOf(hostId, sessionId)] ?? null) : null));
  useEffect(() => {
    if (applies) void loadQuotaContinue(hostId, sessionId);
  }, [applies, hostId, sessionId]);
  return view;
}

function settle(hostId: string, result: QuotaContinueResult): void {
  if (result.ok) put(hostId, result.view);
  else useApp.getState().notify(translate("quotaContinue.failed", { error: result.error.message }), "error");
}

/** 额度用完后自动继续 on / off for the agent. */
export async function setQuotaContinue(hostId: string, sessionId: string, enabled: boolean): Promise<void> {
  settle(hostId, await hostApi(hostId).setQuotaAutoContinue(sessionId, enabled));
}

/** The agent's own switch (layers): follow its account, on, off. */
export async function setQuotaContinueSetting(hostId: string, sessionId: string, setting: QuotaSetting): Promise<void> {
  settle(hostId, await hostApi(hostId).setQuotaAutoContinueSetting(sessionId, setting));
}

/** The host's cutex has the layered defaults. */
export function quotaLayersSupported(features: ReadonlySet<string>): boolean {
  return features.has(QUOTA_CONTINUE_LAYERS_FEATURE);
}

function putDefaults(hostId: string, defaults: QuotaDefaults | null): void {
  useQuotaCache.setState((s) => ({ defaults: { ...s.defaults, [hostId]: defaults } }));
}

const defaultsInflight = new Map<string, Promise<void>>();

export function loadQuotaDefaults(hostId: string): Promise<void> {
  follow();
  const running = defaultsInflight.get(hostId);
  if (running) return running;
  const run = (async () => {
    try {
      putDefaults(hostId, await hostApi(hostId).quotaAutoContinueDefaults());
    } catch {
      // Keep the last defaults.
    } finally {
      defaultsInflight.delete(hostId);
    }
  })();
  defaultsInflight.set(hostId, run);
  return run;
}

/** The host's layered defaults, loaded while mounted where it has them (undefined: loading or not supported). */
export function useQuotaDefaults(hostId: string, supported: boolean): QuotaDefaults | null | undefined {
  const defaults = useQuotaCache((s) => (supported ? s.defaults[hostId] : undefined));
  useEffect(() => {
    if (supported) void loadQuotaDefaults(hostId);
  }, [supported, hostId]);
  return defaults;
}

function settleDefaults(hostId: string, result: QuotaDefaultsResult): void {
  if (result.ok) putDefaults(hostId, result.defaults);
  else useApp.getState().notify(translate("quotaContinue.failed", { error: result.error.message }), "error");
}

/** The global switch. */
export async function setQuotaGlobal(hostId: string, enabled: boolean): Promise<void> {
  settleDefaults(hostId, await hostApi(hostId).setQuotaAutoContinueGlobal(enabled));
}

/** An account's switch: follow the global one, on, off. */
export async function setQuotaAccount(hostId: string, accountId: string, setting: QuotaSetting): Promise<void> {
  settleDefaults(hostId, await hostApi(hostId).setQuotaAutoContinueAccount(accountId, setting));
}

/** 取消 the pending continuation (the switch stays on). */
export async function cancelQuotaContinue(hostId: string, sessionId: string): Promise<void> {
  settle(hostId, await hostApi(hostId).cancelQuotaAutoContinue(sessionId));
}
