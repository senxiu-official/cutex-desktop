// À LA UNE's scope (owner 2026-11-29): 全部, or one assistant. By default it follows the place it is in — on the right,
// beside an assistant's conversation, that assistant, else the default one; in the main area the default one. The right
// side and the main area remember the owner's choice separately; on the right a choice holds for the conversation it was
// made beside (another conversation follows again). With a single assistant there is no 全部. Entries ask for a scope and
// a tab with the former page's params (`host` + `id`, `tab`, `view=requests`, `scope=all`, `template` + `review` …), so
// old links land where they pointed. Non-component exports only (Fast Refresh).
import { createContext, useContext, useSyncExternalStore } from "react";
import { create } from "zustand";
import type { HostPa } from "../../lib/personalAssistantStore";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { useApp } from "../../store";
import { services } from "../app";
import type { DefaultAssistantRef } from "./defaultAssistant";
import type { PaPageSelection } from "./AssistantPicker";
import { DETAIL_TABS, templateFocus } from "./detailTabs";
import { SHELF_TABS, setShelfIn, useMainShelf, usePaShelf, type ShelfPatch, type ShelfTarget } from "./shelfModel";
import { AGENT_PAGE_KIND, allAssistants, rightKindNow, selectedConvNow, todayTarget, TODAY_KIND, type TodayTarget } from "./todayModel";

export const PA_PAGE = "personal-assistants.page";

export type AlaUneScope = { kind: "follow" } | { kind: "all" } | { kind: "one"; hostId: string; assistantId: string };
export type AlaUnePlacement = "shelf" | "main";
const FOLLOW: AlaUneScope = { kind: "follow" };

interface Scopes {
  shelf: AlaUneScope;
  /** The conversation the right side's choice was made beside. */
  shelfConv: string | null;
  main: AlaUneScope;
}
export const useAlaUneScopes = create<Scopes>(() => ({ shelf: FOLLOW, shelfConv: null, main: FOLLOW }));

export const convKey = (hostId: string | null, sessionId: string | null): string | null => (hostId && sessionId ? `${hostId}\n${sessionId}` : null);

/** The scope a place shows now (the right side's choice only beside the conversation it was made for). */
export function scopeFor(s: Scopes, placement: AlaUnePlacement, conv: string | null): AlaUneScope {
  if (placement === "main") return s.main;
  return s.shelfConv === conv ? s.shelf : FOLLOW;
}

export function setAlaUneScope(placement: AlaUnePlacement, scope: AlaUneScope, conv: string | null = null): void {
  useAlaUneScopes.setState(placement === "main" ? { main: scope } : { shelf: scope, shelfConv: conv });
}

/** The scope picker's choice in a place: 全部, an assistant (./paHooks rowKey), or 创建 (the page's form). */
export function pickScope(p: PaPageSelection, placement: AlaUnePlacement, conv: string | null): void {
  if (p.kind === "new") return void services.ui.openPage(PA_PAGE, { view: "new" });
  if (p.kind === "all") return setAlaUneScope(placement, { kind: "all" }, conv);
  const at = p.key.indexOf("\n");
  setAlaUneScope(placement, { kind: "one", hostId: p.key.slice(0, at), assistantId: p.key.slice(at + 1) }, conv);
}

/** The place a component is drawn in and the conversation beside it (À LA UNE provides it). */
export const AlaUnePlaceContext = createContext<{ placement: AlaUnePlacement; conv: string | null }>({ placement: "shelf", conv: null });
export const useAlaUnePlace = () => useContext(AlaUnePlaceContext);

export type AlaUneShown = { kind: "all" } | { kind: "one"; hostId: string; assistant: PaAssistant; own: boolean };

/**
 * What a place shows: 全部 (only with more than one assistant), the assistant chosen (while it exists), else what the
 * place follows (`follow`: ./todayModel todayTarget — the conversation's assistant on the right, else the default).
 */
export function resolveAlaUne(scope: AlaUneScope, follow: TodayTarget | null, byHost: Record<string, HostPa>): AlaUneShown | null {
  const all = allAssistants(byHost);
  if (scope.kind === "all") {
    if (all.length > 1) return { kind: "all" };
    const only = all[0];
    return only ? { kind: "one", hostId: only.hostId, assistant: only.assistant, own: !!follow?.own && follow.assistant.id === only.assistant.id && follow.hostId === only.hostId } : null;
  }
  if (scope.kind === "one") {
    const a = byHost[scope.hostId]?.assistants.find((x) => x.id === scope.assistantId);
    if (a) return { kind: "one", hostId: scope.hostId, assistant: a, own: !!follow?.own && follow.hostId === scope.hostId && follow.assistant.id === a.id };
  }
  return follow ? { kind: "one", hostId: follow.hostId, assistant: follow.assistant, own: follow.own } : null;
}

/** What a place follows: on the right the conversation's assistant (else the default), in the main area the default. */
export function followTarget(placement: AlaUnePlacement, byHost: Record<string, HostPa>, hostId: string | null, sessionId: string | null, stored: DefaultAssistantRef | null): TodayTarget | null {
  return placement === "main" ? todayTarget(byHost, null, null, stored) : todayTarget(byHost, hostId, sessionId, stored);
}

/** An entry's ask, in the former page's params. */
export type AlaUneParams = Readonly<Record<string, string | number | undefined>>;

export interface AlaUneAsk {
  scope: AlaUneScope | null;
  patch: ShelfPatch;
}

const OLD_TABS = new Set<string>([...SHELF_TABS, ...DETAIL_TABS, "manage"]);

/**
 * An entry's params as a scope and a tab: `host` + `id` one assistant, `view=requests` 全部 › 请求 (the former 全部请求),
 * `scope=all` 全部; `tab` a tab (a page link's former 议程 `today` = À LA UNE with 完整议程 open), `template` + `review` the 定期任务
 * to show first, `request` a 待你确认 to open. Null: nothing asked (the place keeps its own).
 */
export function askFromParams(p: AlaUneParams, fromPage = false): AlaUneAsk | null {
  const str = (k: string) => (typeof p[k] === "string" && p[k] ? (p[k] as string) : undefined);
  const host = str("host"), id = str("id");
  const scope: AlaUneScope | null = p.view === "requests" || p.scope === "all" ? { kind: "all" } : host && id ? { kind: "one", hostId: host, assistantId: id } : null;
  const patch: ShelfPatch = {};
  if (p.view === "requests") patch.tab = "requests";
  const tab = typeof p.tab === "string" && OLD_TABS.has(p.tab) ? (p.tab as ShelfTarget) : null;
  if (tab) {
    patch.tab = tab;
    // The former page's 议程 tab (a page link): À LA UNE with its full agenda in place.
    if (tab === "today" && fromPage) patch.agenda = true;
    if (tab === "requests") patch.project = null;
  }
  const focus = templateFocus({ template: str("template"), review: str("review"), reviewRevision: str("reviewRevision") });
  if (focus && host && id) {
    patch.tab = "templates";
    patch.templateFocus = { ...focus, hostId: host, assistantId: id };
  }
  const request = str("request");
  if (request) patch.focusRequest = request;
  return scope || Object.keys(patch).length ? { scope, patch } : null;
}

/** Applies an ask to a place (its scope and its own tab state). */
export function applyAsk(placement: AlaUnePlacement, ask: AlaUneAsk, conv: string | null = null): void {
  if (ask.scope) setAlaUneScope(placement, ask.scope, conv);
  if (Object.keys(ask.patch).length) setShelfIn(placement === "main" ? useMainShelf : usePaShelf, ask.patch);
}

/** The ask as the right side's pane params (./TodayPane applies them for the conversation beside it). */
export function paneParams(p: AlaUneParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (typeof v === "string" && v) out[k] = v;
  return out;
}

/** À LA UNE on the right (the focused conversation's Shelf), on what the params ask for. */
export function openAlaUneShelf(p: AlaUneParams = {}): void {
  // Beside the assistant's own conversation: the 「{{agent}}」 page, the ask applied here (the page has no params).
  if (rightKindNow() === AGENT_PAGE_KIND) {
    const ask = askFromParams(p);
    const c = selectedConvNow();
    if (ask) applyAsk("shelf", ask, convKey(c.hostId, c.sessionId));
    return void services.panes.open(AGENT_PAGE_KIND, {}, { focus: true });
  }
  void services.panes.open(TODAY_KIND, paneParams(p), { focus: true });
}

/**
 * À LA UNE in the main area (the 个人助理 page's place, over the conversation column), on what the params ask for. The
 * page itself opens with no params: the ask is applied to the main area's memory here, so a later open keeps it.
 */
export function openAlaUneMain(p: AlaUneParams = {}): void {
  const ask = askFromParams(p);
  if (ask) applyAsk("main", ask);
  useApp.setState({ view: { kind: "page", page: PA_PAGE, params: {} } });
}

// ---- 全部 › À LA UNE: 待你确认 by time (each row says whose) or by assistant (owner 2026-11-29; this device) ----

export type DecideGrouping = "time" | "assistant";
const GROUPING_KEY = "cutex-desktop.personal-assistants.all-decide-by";
const groupingListeners = new Set<() => void>();
const readGrouping = (): DecideGrouping => {
  try {
    return localStorage.getItem(GROUPING_KEY) === "assistant" ? "assistant" : "time";
  } catch {
    return "time";
  }
};
export function setDecideGrouping(next: DecideGrouping): void {
  try {
    localStorage.setItem(GROUPING_KEY, next);
  } catch {
    // this device only
  }
  for (const l of groupingListeners) l();
}
export function useDecideGrouping(): DecideGrouping {
  return useSyncExternalStore(
    (l) => {
      groupingListeners.add(l);
      return () => groupingListeners.delete(l);
    },
    readGrouping,
    () => "time",
  );
}
