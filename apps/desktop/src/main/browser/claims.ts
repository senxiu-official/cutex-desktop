import { rmSync } from "node:fs";
import type { BrowserClaimAuditView } from "../../shared/browser";
import { browserClaimOpenTarget, pickBrowserClaimTab, type BrowserClaimTab } from "../../shared/browserClaim";

export function removeBrowserClaimPolicyFile(file: string): void { try { rmSync(file, { force: true }); } catch {} }

export type BrowserDirectClaimTab = BrowserClaimTab & { usable: boolean };
export type BrowserDirectClaimPlan = { action: "grant"; tab: BrowserClaimTab } | { action: "open"; url: string } | { action: "none" };

export function planDirectClaim(input: { tabs: readonly BrowserDirectClaimTab[]; hint?: string; ownedSlugs: readonly string[] }): BrowserDirectClaimPlan {
  const candidates = input.tabs.filter(tab => tab.usable);
  const tab = pickBrowserClaimTab(candidates, input.hint, input.ownedSlugs);
  if (tab) { const { usable: _usable, ...plain } = tab; return { action: "grant", tab: plain }; }
  const url = browserClaimOpenTarget(input.hint, input.ownedSlugs);
  return url ? { action: "open", url } : { action: "none" };
}

export class BrowserClaimAudit {
  private entries: (BrowserClaimAuditView & { hostId: string })[] = [];
  constructor(private readonly log: (line: string) => void = line => console.info(line)) {}
  add(hostId: string, entry: BrowserClaimAuditView): void {
    this.entries.unshift({ hostId, ...entry }); this.entries.length = Math.min(this.entries.length, 64);
    this.log(`browser claim granted host=${hostId} agent=${entry.sessionId} origin=${entry.origin}`);
  }
  list(hostId: string): BrowserClaimAuditView[] { return this.entries.filter(e => e.hostId === hostId).map(({ hostId: _h, ...view }) => view); }
}
