// 浏览器身份与智能体 (owner 2026-12-01, design .claude/reports/browser-identity-simplify.md, r308): who may use an
// identity, each agent's own and one-time identities, the tab's identity label and the send confirmation, as the
// renderer reads them. Core lib, so the browser module (Settings, tabs) and the 个人助理 权限 page share it without
// importing each other. Shapes are shared/ (frozen contract, docs/research/browser-identities-r308-contract.md §B).
// Main owns every value and re-checks every request; a main without these methods/fields shows today's UI.
import { create } from "zustand";
import { bridge } from "../bridge";
import type { BrowserAgentIdentityView, BrowserIdentityAccess, BrowserIdentityBridge, BrowserIdentityEvent, BrowserIdentityView } from "../../../shared/browserIdentity";
export { DEFAULT_BROWSER_IDENTITY_ACCESS, LEGACY_AGENT_IDENTITY_ID } from "../../../shared/browserIdentity";
export type { BrowserAgentIdentityView, BrowserIdentityAccess } from "../../../shared/browserIdentity";
export type { BrowserSendConfirmOutcome, BrowserSendConfirmView, BrowserTabIdentityView } from "../../../shared/browser";
import { DEFAULT_BROWSER_IDENTITY_ACCESS } from "../../../shared/browserIdentity";

/** 只有我 / 我和选定的助理 / 我和所有助理. */
export type BrowserAssistantAccess = BrowserIdentityAccess["assistants"];
/** An assistant by its record, never its session (a PA whose runtime changes keeps its access). */
export type BrowserAssistantRef = BrowserIdentityAccess["chosen"][number];
export const BROWSER_ACCESS_CHOSEN_MAX = 64;

/** An owner identity as main lists it; `access` may be missing from a main older than r308 (read as only the owner). */
export type BrowserIdentityWithAccess = Omit<BrowserIdentityView, "access"> & { access?: BrowserIdentityAccess };

/** The r308 identity-bridge methods, absent on an older main. */
export type BrowserIdentityAccessBridge = Pick<BrowserIdentityBridge, "setAccess" | "agentIdentities" | "clearAgentIdentity">;

export const browserIdentityBridge = (): BrowserIdentityBridge | undefined => bridge.browser?.identities ?? previewBridge();
/** Dev preview only (browser mock `?browserIdentities`): the in-memory identities while the preview has no browser bridge. */
const previewBridge = (): BrowserIdentityBridge | undefined =>
  import.meta.env.DEV && typeof window !== "undefined" ? (window as { __cutexPreviewBrowserIdentities?: BrowserIdentityBridge }).__cutexPreviewBrowserIdentities : undefined;

/** The access methods when this main has them. */
export function accessBridge(): (BrowserIdentityBridge & BrowserIdentityAccessBridge) | undefined {
  const ids = browserIdentityBridge() as (BrowserIdentityBridge & Partial<BrowserIdentityAccessBridge>) | undefined;
  return ids && typeof ids.setAccess === "function" && typeof ids.agentIdentities === "function" ? (ids as BrowserIdentityBridge & BrowserIdentityAccessBridge) : undefined;
}

export const accessOf = (view: BrowserIdentityWithAccess | undefined): BrowserIdentityAccess => view?.access ?? DEFAULT_BROWSER_IDENTITY_ACCESS;
export const sameAssistant = (a: BrowserAssistantRef, b: BrowserAssistantRef) => a.hostId === b.hostId && a.assistantId === b.assistantId;

/** Whether an assistant may open tabs in this identity (display only; main decides). */
export function assistantMayUse(view: BrowserIdentityWithAccess, who: BrowserAssistantRef): boolean {
  const access = accessOf(view);
  return access.assistants === "all" || (access.assistants === "chosen" && access.chosen.some((c) => sameAssistant(c, who)));
}

/** The access with one assistant ticked or unticked (from the assistant's side): none → chosen with it; all stays all. */
export function withAssistant(access: BrowserIdentityAccess, who: BrowserAssistantRef, on: boolean): BrowserIdentityAccess {
  if (access.assistants === "all") return access;
  const rest = access.chosen.filter((c) => !sameAssistant(c, who));
  const chosen = on ? [...rest, who].slice(0, BROWSER_ACCESS_CHOSEN_MAX) : rest;
  return { ...access, assistants: chosen.length ? "chosen" : "none", chosen };
}

/**
 * The owner identities and agent identities as the access UI reads them, outside the browser module (个人助理 权限).
 * One read plus main's identity events while mounted somewhere; `supported` false on a main without access.
 */
interface AccessStore {
  supported: boolean;
  identities: BrowserIdentityWithAccess[] | null;
  agents: BrowserAgentIdentityView[] | null;
}
export const useBrowserAccess = create<AccessStore>(() => ({ supported: false, identities: null, agents: null }));

let watchers = 0;
let stop: (() => void) | null = null;
/** Reads once and follows main's events while anything watches; returns the unwatch. */
export function watchBrowserAccess(): () => void {
  watchers++;
  if (watchers === 1) stop = start();
  return () => {
    watchers--;
    if (watchers === 0) { stop?.(); stop = null; }
  };
}
export function refreshBrowserAccess(): void {
  const ids = accessBridge();
  if (!ids) { useBrowserAccess.setState({ supported: false }); return; }
  void ids.state().then((s) => useBrowserAccess.setState({ supported: true, identities: s.identities as BrowserIdentityWithAccess[] }), () => useBrowserAccess.setState({ supported: false }));
  void ids.agentIdentities().then((agents) => useBrowserAccess.setState({ agents }), () => useBrowserAccess.setState({ agents: [] }));
}
function start(): () => void {
  const ids = accessBridge();
  if (!ids) { useBrowserAccess.setState({ supported: false }); return () => {}; }
  refreshBrowserAccess();
  return ids.subscribe((event: BrowserIdentityEvent) => {
    if (event.kind === "identities") useBrowserAccess.setState({ supported: true, identities: event.state.identities as BrowserIdentityWithAccess[] });
    if ((event as { kind: string }).kind === "agentIdentities") refreshBrowserAccess();
  });
}

/** Saves an identity's access (main checks the revision; the event refreshes every reader). */
export async function saveIdentityAccess(view: BrowserIdentityWithAccess, access: BrowserIdentityAccess): Promise<void> {
  const ids = accessBridge();
  if (!ids) throw new Error("unsupported_operation");
  await ids.setAccess(view.id, view.revision, access);
}
