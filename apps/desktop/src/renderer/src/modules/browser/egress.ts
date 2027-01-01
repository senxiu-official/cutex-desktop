// 固定出口 (account fingerprint isolation, owner 2026-12-15; contract .claude/reports/fingerprint-egress-ui-contract-20261215.md):
// main's named proxy exits and each owner identity's choice, as display data. Main keeps the endpoints, the credentials
// (never sent here) and applies the exit; every change is a request it re-checks. A preload without `egress` = no UI.
import { create } from "zustand";
import type { BrowserIdentityBridge } from "../../../../shared/browserIdentity";
import { parseProxyUrl } from "../../../../shared/proxy";
import { BROWSER_EGRESS_EXIT_NAME_MAX, hasBrowserEgressCredentialText, type BrowserIdentityEgressBridge, type BrowserIdentityEgressState } from "../../../../shared/browserEgress";
import { errorCode, identityBridge, onBrowserIdentityEvent } from "./identities";

interface EgressStore {
  /** Main answered `egress.state()`: the settings show. */
  supported: boolean;
  state: BrowserIdentityEgressState | null;
  /** Main's code when the first read failed and nothing arrived since (the card says so and offers 重试). */
  failed: string | null;
  /** The last failed request: which row asked (`exit:<id>`, `new`, `identity:<id>`) and main's code. */
  error: { target: string; code: string } | null;
}

export const useBrowserEgress = create<EgressStore>(() => ({ supported: false, state: null, failed: null, error: null }));

export const egressBridge = (): BrowserIdentityEgressBridge | undefined =>
  (identityBridge() as (BrowserIdentityBridge & { egress?: BrowserIdentityEgressBridge }) | undefined)?.egress;

/** Events and request answers carry the same snapshot; an older sequence never replaces a newer one. */
export function acceptEgressState(next: BrowserIdentityEgressState): void {
  const now = useBrowserEgress.getState().state;
  if (now && next.sequence < now.sequence) return;
  useBrowserEgress.setState({ supported: true, state: next, failed: null });
}

/** Reads the state. A failed read hides nothing that already arrived (an event may have come first). */
export async function readBrowserEgress(isLive: () => boolean = () => true): Promise<void> {
  const egress = egressBridge();
  if (!egress) return;
  try {
    const state = await egress.state();
    if (isLive()) acceptEgressState(state);
  } catch (e) {
    if (isLive() && !useBrowserEgress.getState().state) useBrowserEgress.setState({ supported: false, state: null, failed: errorCode(e) });
  }
}

/** Reads the state once and follows main's `egress` events; returns the unsubscribe. */
export function watchBrowserEgress(): () => void {
  if (!egressBridge()) { useBrowserEgress.setState({ supported: false, state: null, failed: null }); return () => {}; }
  let live = true;
  void readBrowserEgress(() => live);
  const off = onBrowserIdentityEvent((event) => {
    const e = event as { kind: string; state?: BrowserIdentityEgressState };
    if (e.kind === "egress" && e.state) acceptEgressState(e.state);
  });
  return () => { live = false; off(); };
}

/** Runs one request; true when main accepted it. The failure's code stays for the row that asked (`target`). */
export async function egressRequest(target: string, run: (egress: BrowserIdentityEgressBridge) => Promise<BrowserIdentityEgressState>): Promise<boolean> {
  const egress = egressBridge();
  if (!egress) { useBrowserEgress.setState({ error: { target, code: "unsupported_operation" } }); return false; }
  try {
    acceptEgressState(await run(egress));
    if (useBrowserEgress.getState().error?.target === target) useBrowserEgress.setState({ error: null });
    return true;
  } catch (e) {
    useBrowserEgress.setState({ error: { target, code: errorCode(e) } });
    return false;
  }
}

const ENDPOINT = /^(http|socks5):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+):(\d{1,5})\/?$/i;
export type EndpointProblem = "empty" | "credentials" | "scheme" | "format";
/** The form's own check before main's (main decides: `invalid_endpoint`). */
export function endpointProblem(raw: string): EndpointProblem | null {
  const value = raw.trim();
  if (!value) return "empty";
  if (value.includes("@")) return "credentials";
  if (!/^(http|socks5):\/\//i.test(value)) return "scheme";
  const m = ENDPOINT.exec(value);
  if (!m || Number(m[3]) < 1 || Number(m[3]) > 65535) return "format";
  return null;
}

export const isSocksEndpoint = (endpoint: string): boolean => /^socks5:\/\//i.test(endpoint);

/** Identities bound to an exit (shown on its row; they show 「所选出口已移除」 after it is deleted). */
export function identitiesUsing(state: BrowserIdentityEgressState, exitId: string): string[] {
  return Object.entries(state.identities).filter(([, s]) => s.exitId === exitId).map(([id]) => id);
}

// The form's own checks before main's (the same rules: shared browserEgressExitFields; main answers invalid_request /
// credentials_in_field).

/** Main's name limit: 40 UTF-16 code units (an emoji can count 2). */
export const EXIT_NAME_MAX = BROWSER_EGRESS_EXIT_NAME_MAX;
export type NameProblem = "empty" | "long";
export function nameProblem(raw: string): NameProblem | null {
  const value = raw.trim();
  return !value ? "empty" : value.length > EXIT_NAME_MAX ? "long" : null;
}

/** A proxy address with credentials in it: the form drops it at once (shared rule, percent-encoded forms included). */
export const credentialLike = hasBrowserEgressCredentialText;

/** The same exit address as main stores it (`scheme://host:port`): only a real change drops its credentials. */
export function sameEndpoint(a: string, b: string): boolean {
  const x = parseProxyUrl(a), y = parseProxyUrl(b);
  return "display" in x && "display" in y ? x.display === y.display : a.trim() === b.trim();
}
