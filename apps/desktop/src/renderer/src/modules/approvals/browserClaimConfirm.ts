// Which confirmation a tab hand-over asks on the 审批 page (pure: no bridge, no controller).
import type { BrowserTabView } from "../../../../shared/browser";

/**
 * The 审批 page's confirmation, by whose logins the tab carries: an agent-pool tab has the agent's own identity (none
 * of the owner's logins); an owner tab of a named identity says which; otherwise (the default identity, or a main that
 * does not report it) the neutral sentence about the tab's existing sign-in state.
 */
export function browserClaimConfirmText(tab: Pick<BrowserTabView, "pool" | "identity">, vars: { name: string; tab: string }):
  ["approvals.browser.confirmClaim" | "approvals.browser.confirmClaimAgentPool", { name: string; tab: string }] | ["approvals.browser.confirmClaimOwner", { name: string; tab: string; identity: string }] {
  if (tab.pool === "agent") return ["approvals.browser.confirmClaimAgentPool", vars];
  if (tab.identity?.kind === "owner" && tab.identity.name) return ["approvals.browser.confirmClaimOwner", { ...vars, identity: tab.identity.name }];
  return ["approvals.browser.confirmClaim", vars];
}
