// Per-device first conversation and optional sidebar prompts. Only ids and progress flags are saved here.
import { useSyncExternalStore } from "react";

export type TryNextItem = "delegate" | "side" | "agentPage" | "browser" | "device" | "assistant" | "customize";
/** Every item that can be ticked (kept in storage). */
export const TRY_NEXT_ITEMS: readonly TryNextItem[] = ["delegate", "side", "agentPage", "browser", "device", "assistant", "customize"];
/**
 * The cards, in order (owner 2026-12-18, feature inventory B): 让主管分一件事 first, then 并排打开文件, 看它在做什么,
 * 用内置浏览器 and the phone. {{assistant}} and 自定义桌面 are links under 「还有」; the chip counts the cards only.
 */
export const TRY_NEXT_CARDS: readonly TryNextItem[] = ["delegate", "side", "agentPage", "browser", "device"];

export interface AgentRef {
  hostId: string;
  sessionId: string;
}

export interface StartState {
  /** The agent the first message went to (where 接下来可以试试 shows); null = none yet. */
  agent: AgentRef | null;
  collapsed: boolean;
  dismissed: boolean;
  /** Items the owner finished. */
  done: TryNextItem[];
  /** The sample project's agent per host. */
  sample: Record<string, string>;
  /**
   * This device started from the empty 开始使用 card (no agents yet), or the owner reopened 开始使用 from 帮助: the sidebar
   * bubble may show. People who already had agents or projects are never prompted (owner 2026-12-09).
   */
  fresh: boolean;
  /** Latest agent explicitly created in a chosen folder during onboarding. No path is persisted here. */
  folderAgent: AgentRef | null;
  replied: boolean;
  launches: number;
  folderDismissed: boolean;
  projectDismissed: boolean;
  /** The runtime card (after 开始使用 is complete) was closed with 「我知道了」; 帮助 → 开始使用 shows it again. */
  runtimeCardSeen: boolean;
}

export const START_KEY = "cutex-desktop.start";
const EMPTY: StartState = { agent: null, collapsed: false, dismissed: false, done: [], sample: {}, fresh: false, folderAgent: null, replied: false, launches: 0, folderDismissed: false, projectDismissed: false, runtimeCardSeen: false };

function isRef(v: unknown): v is AgentRef {
  return !!v && typeof v === "object" && typeof (v as AgentRef).hostId === "string" && typeof (v as AgentRef).sessionId === "string";
}

function load(): StartState {
  try {
    const raw = JSON.parse(localStorage.getItem(START_KEY) ?? "null") as Partial<StartState> | null;
    if (!raw || typeof raw !== "object") return EMPTY;
    const sample = raw.sample && typeof raw.sample === "object" ? Object.fromEntries(Object.entries(raw.sample).filter(([, v]) => typeof v === "string")) : {};
    return {
      agent: isRef(raw.agent) ? { hostId: raw.agent.hostId, sessionId: raw.agent.sessionId } : null,
      collapsed: raw.collapsed === true,
      dismissed: raw.dismissed === true,
      done: Array.isArray(raw.done) ? raw.done.filter((x): x is TryNextItem => TRY_NEXT_ITEMS.includes(x as TryNextItem)) : [],
      sample,
      fresh: raw.fresh === true,
      folderAgent: isRef(raw.folderAgent) ? { hostId: raw.folderAgent.hostId, sessionId: raw.folderAgent.sessionId } : null,
      replied: raw.replied === true,
      launches: Number.isSafeInteger(raw.launches) && raw.launches! > 0 ? Math.min(3, raw.launches!) : 0,
      folderDismissed: raw.folderDismissed === true,
      projectDismissed: raw.projectDismissed === true,
      runtimeCardSeen: raw.runtimeCardSeen === true,
    };
  } catch {
    return EMPTY;
  }
}

let state = load();
const listeners = new Set<() => void>();

function save(next: StartState): void {
  state = next;
  try {
    localStorage.setItem(START_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: kept for this run
  }
  listeners.forEach((l) => l());
}

export function getStartState(): StartState {
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useStartState(): StartState {
  return useSyncExternalStore(subscribe, getStartState);
}

/** Called once at renderer startup, outside React (not once per conversation or StrictMode mount). */
export function noteAppLaunch(): void {
  // The one-time sidebar suggestion expires on restart. The full checklist stays in Help.
  const launches = Math.min(3, state.launches + 1);
  const dismissed = state.dismissed || state.replied;
  if (launches !== state.launches || dismissed !== state.dismissed) save({ ...state, launches, dismissed });
}

export function noteFirstAgent(agent: AgentRef): void {
  if (state.agent?.hostId === agent.hostId && state.agent.sessionId === agent.sessionId) return;
  save({ ...state, agent, replied: false, collapsed: false });
}

export function noteFolderAgent(hostId: string, sessionId: string): void {
  if (state.agent?.hostId === hostId && !state.projectDismissed) save({ ...state, folderAgent: { hostId, sessionId } });
}

export function noteFirstReply(hostId: string, sessionId: string): void {
  if (!state.replied && state.agent?.hostId === hostId && state.agent.sessionId === sessionId) save({ ...state, replied: true });
}

export function dismissSuggestion(kind: "folder" | "project"): void {
  save({ ...state, [kind === "folder" ? "folderDismissed" : "projectDismissed"]: true });
}

export function setTryNextCollapsed(collapsed: boolean): void {
  save({ ...state, collapsed });
}

export function dismissTryNext(): void {
  save({ ...state, dismissed: true });
}

/** Expand the Help list without reviving the one-time sidebar suggestion. */
export function reopenTryNext(): void {
  save({ ...state, dismissed: state.dismissed || state.replied, collapsed: false });
}

export function markTryNextDone(item: TryNextItem): void {
  if (!state.done.includes(item)) save({ ...state, done: [...state.done, item] });
}

/** Whether `agent` is where the first-reply suggestion belongs. */
export function tryNextFor(s: StartState, hostId: string, sessionId: string): boolean {
  return s.replied && !s.dismissed && !!s.agent && s.agent.hostId === hostId && s.agent.sessionId === sessionId;
}

export function rememberSample(hostId: string, sessionId: string): void {
  save({ ...state, sample: { ...state.sample, [hostId]: sessionId } });
}

/** The empty main area showed 开始使用 on a first run: this device may get the sidebar bubble later. */
export function noteFreshStart(): void {
  if (!state.fresh) save({ ...state, fresh: true });
}

/** The runtime card's 「我知道了」 (the only way it closes; owner 2026-12-09). */
export function dismissRuntimeCard(): void {
  if (!state.runtimeCardSeen) save({ ...state, runtimeCardSeen: true });
}

/** 帮助 → 开始使用: the runtime card shows again. */
export function reopenRuntimeCard(): void {
  if (state.runtimeCardSeen) save({ ...state, runtimeCardSeen: false });
}

/** Tests: read storage again. */
export function reloadStartState(): void {
  state = load();
  listeners.forEach((l) => l());
}
