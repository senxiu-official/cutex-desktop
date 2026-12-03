// browser_claim, two paths (r308). A host with browser-identities-v1 sends the claim as a command: main picks an owner
// tab in an identity open to that agent (`planDirectClaim`) and grants it itself, no approval and no card. An older
// host keeps the approval round trip: main grants local pages without asking (owner decision 2026-10-13; the
// per-profile setting and 「一直允许」 were removed in r308) by the same exact owner-tab selection the 「交给…」 menu
// performs (lease source `claim`), so cutex still consumes its own approval record; everything else waits for the
// owner's card.
import { rmSync } from "node:fs";
import type { BrowserClaimAuditView } from "../../shared/browser";
import {
  browserClaimApproval, browserClaimOpenTarget, browserClaimOrigin, browserClaimScore, browserLocalPage, DEFAULT_BROWSER_CLAIM_MODE, pickBrowserClaimTab, planBrowserClaim,
  type BrowserClaimAutoReason, type BrowserClaimTab,
} from "../../shared/browserClaim";
import type { ApprovalRecord } from "../../shared/ipc";
import { BrowserRelayError } from "./relayTypes";

const key = (...parts: string[]) => JSON.stringify(parts);

/** r307's per-profile claim modes: removed with the setting (first run of r308; a missing file is fine). */
export function removeBrowserClaimPolicyFile(file: string): void { try { rmSync(file, { force: true }); } catch { /* Left for the next start. */ } }

/** A tab a direct claim may consider: `usable` = its identity is open to the caller (or it is the caller's own). */
export type BrowserDirectClaimTab = BrowserClaimTab & { usable: boolean };
export type BrowserDirectClaimPlan = { action: "grant"; tab: BrowserClaimTab } | { action: "open"; url: string } | { action: "none" };

/**
 * A direct claim (browser-identities-v1): the best-scoring tab (urlHint, then the agent's own services) among tabs in
 * identities the caller may use, plus local pages (loopback, cutex services: no login worth guarding) in any owner
 * tab. Without one, a local urlHint (or the agent's only service) is opened in a new owner tab. Nothing else is
 * revealed: a matching tab in an identity the caller may not use reads as no tab at all.
 */
export function planDirectClaim(input: { tabs: readonly BrowserDirectClaimTab[]; hint?: string; ownedSlugs: readonly string[] }): BrowserDirectClaimPlan {
  const candidates = input.tabs.filter(t => t.usable || t.pool === "owner" && browserLocalPage(t.url));
  const tab = pickBrowserClaimTab(candidates, input.hint, input.ownedSlugs);
  if (tab) { const { usable: _usable, ...plain } = tab; return { action: "grant", tab: plain }; }
  const url = browserClaimOpenTarget(input.hint, input.ownedSlugs);
  return url ? { action: "open", url } : { action: "none" };
}

/** Automatic grants of this run (bounded), also written to the main log. */
export class BrowserClaimAudit {
  private entries: (BrowserClaimAuditView & { hostId: string })[] = [];
  constructor(private readonly log: (line: string) => void = line => console.info(line)) {}
  add(hostId: string, entry: BrowserClaimAuditView): void {
    this.entries.unshift({ hostId, ...entry }); this.entries.length = Math.min(this.entries.length, 64);
    this.log(`browser claim auto-granted (auto: ${entry.reason === "direct" ? "identity open to the agent" : "local page"}) host=${hostId} agent=${entry.sessionId} approval=${entry.approvalId || "-"} origin=${entry.origin}`);
  }
  list(hostId: string): BrowserClaimAuditView[] { return this.entries.filter(e => e.hostId === hostId).map(({ hostId: _h, ...view }) => view); }
}

export interface BrowserClaimDeps {
  /** Slugs of cutex services this agent owns (matched when the claim has no urlHint). */
  ownedServices(hostId: string, sessionId: string): Promise<string[]>;
  /** Tabs main can hand over now (attached, loaded, no lease / control), both pools. */
  tabs(hostId: string): BrowserClaimTab[];
  /** The exact owner-tab selection with lease source `claim` (cutex consumes the approval). */
  grant(hostId: string, tab: BrowserClaimTab, approval: ApprovalRecord, auto?: BrowserClaimAutoReason): Promise<void>;
  /** Open a local page in a new owner tab shown in the agent's lane; resolves once it is attached and loaded. */
  openTab(hostId: string, url: string, sessionId: string): Promise<BrowserClaimTab>;
  /** The pending record as cutex has it now (owner clicks never trust a renderer copy). */
  approval(hostId: string, approvalId: string): Promise<ApprovalRecord | null>;
  granted(hostId: string, tab: BrowserClaimTab, agentName: string, reason: BrowserClaimAutoReason): void;
  now?(): number;
}

export type BrowserClaimOutcome = "granted" | "ask" | "skip";

export class BrowserClaimCoordinator {
  private pending = new Map<string, { hostId: string; approval: ApprovalRecord }>();
  private attempted = new Map<string, string>();
  private running = new Set<string>();
  /** A consider asked for while one ran (e.g. the tab finished loading meanwhile): run once more after it. */
  private rerun = new Set<string>();
  constructor(private readonly deps: BrowserClaimDeps, readonly audit: BrowserClaimAudit) {}

  /** A claim seen in the host feed or a pending scan. Anything not pending leaves the cache. */
  observe(hostId: string, approval: ApprovalRecord): Promise<BrowserClaimOutcome> {
    const k = key(hostId, approval.approvalId);
    if (approval.kind !== "browser_claim") return Promise.resolve("skip");
    if (approval.state !== "pending") { this.pending.delete(k); this.attempted.delete(k); return Promise.resolve("skip"); }
    this.pending.set(k, { hostId, approval });
    return this.consider(hostId, approval);
  }
  /** Tabs changed (a tab attached or finished loading): reconsider this host's pending claims. */
  retry(hostId: string): void {
    for (const entry of [...this.pending.values()]) if (entry.hostId === hostId) void this.consider(hostId, entry.approval);
  }
  forgetHost(hostId: string): void {
    for (const [k, entry] of this.pending) if (entry.hostId === hostId) { this.pending.delete(k); this.attempted.delete(k); }
  }
  pendingFor(hostId: string): ApprovalRecord[] { return [...this.pending.values()].filter(e => e.hostId === hostId).map(e => e.approval); }

  async consider(hostId: string, approval: ApprovalRecord): Promise<BrowserClaimOutcome> {
    const now = this.deps.now?.() ?? Date.now();
    const details = browserClaimApproval(approval, hostId, now);
    const k = key(hostId, approval.approvalId);
    if (!details) { this.pending.delete(k); return "skip"; }
    if (this.running.has(k)) { this.rerun.add(k); return "skip"; }
    this.running.add(k);
    let outcome: BrowserClaimOutcome = "ask";
    try {
      outcome = await this.decide(hostId, approval, details, k);
      return outcome;
    } finally {
      this.running.delete(k);
      const again = this.rerun.delete(k);
      const latest = this.pending.get(k);
      if (again && outcome !== "granted" && latest) void this.consider(hostId, latest.approval);
    }
  }

  /**
   * cutex's browser_claim waits ~3 s for a grant: the approvals-changed event reaches `observe`
   * directly (no debounce), and when an open tab already matches the urlHint the agent's service
   * list (only a fallback below a hint match) is not fetched at all.
   */
  private async decide(hostId: string, approval: ApprovalRecord, details: NonNullable<ReturnType<typeof browserClaimApproval>>, k: string): Promise<BrowserClaimOutcome> {
    try {
      const sessionId = approval.requesterCutexSessionId;
      const hinted = !!details.urlHint && this.deps.tabs(hostId).some(t => browserClaimScore(t.url, details.urlHint, []) >= 2);
      const ownedSlugs = hinted ? [] : await this.deps.ownedServices(hostId, sessionId).catch(() => []);
      const plan = planBrowserClaim({ mode: DEFAULT_BROWSER_CLAIM_MODE, tabs: this.deps.tabs(hostId), hint: details.urlHint, ownedSlugs, allowed: () => false });
      if (plan.action === "ask") return "ask";
      // A failed attempt is not repeated for the same target; a new tab or page may try again.
      const signature = plan.action === "grant" ? `tab:${plan.tab.guestId}:${plan.tab.pageGeneration}` : `open:${plan.url}`;
      if (this.attempted.get(k) === signature) return "ask";
      this.attempted.set(k, signature);
      const tab = plan.action === "grant" ? plan.tab : await this.deps.openTab(hostId, plan.url, sessionId);
      await this.deps.grant(hostId, tab, approval, plan.reason);
      this.pending.delete(k); this.attempted.delete(k);
      this.audit.add(hostId, { at: new Date(this.deps.now?.() ?? Date.now()).toISOString(), sessionId, agentName: details.agentName, approvalId: approval.approvalId,
        reason: plan.reason, origin: browserClaimOrigin(tab.url) ?? "", title: tab.title });
      this.deps.granted(hostId, tab, details.agentName, plan.reason);
      return "granted";
    } catch (error) {
      console.warn("browser claim auto-grant failed; the owner card stays", error instanceof Error ? error.message : error);
      return "ask";
    }
  }

  /**
   * The owner's 「打开并交给它」: only the claim's own local urlHint (or the agent's only service), as
   * cutex has the record now. A renderer cannot name the page, the agent or a non-local URL.
   */
  async ownerOpen(hostId: string, approvalId: string): Promise<void> {
    const approval = await this.deps.approval(hostId, approvalId);
    const details = browserClaimApproval(approval ?? undefined, hostId, this.deps.now?.() ?? Date.now());
    if (!approval || !details) throw new BrowserRelayError("approval_denied");
    const owned = details.urlHint ? [] : await this.deps.ownedServices(hostId, approval.requesterCutexSessionId).catch(() => []);
    const url = browserClaimOpenTarget(details.urlHint, owned);
    if (!url) throw new BrowserRelayError("external_pages_unavailable");
    const k = key(hostId, approvalId);
    if (this.running.has(k)) throw new BrowserRelayError("busy", undefined, undefined, { reason: "claim_running" });
    this.running.add(k);
    try {
      const tab = await this.deps.openTab(hostId, url, approval.requesterCutexSessionId);
      await this.deps.grant(hostId, tab, approval);
      this.pending.delete(k);
    } finally { this.running.delete(k); this.rerun.delete(k); }
  }
}
