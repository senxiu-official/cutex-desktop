import type { NeedItem } from "./needItems";
import { attentionOn, needsOf } from "./hostAttention";
import type { AgentRow } from "./sidebar";
import type { HostScope } from "./hostScope";
import { hostData } from "./hostScope";
import { hostKey } from "./hostKeys";
import { useApp } from "../store";
import { rowKey, shownName } from "./sidebar";
import { hostDelegations, useDelegations } from "./delegationStore";
import { agentDelegations, delegationBucket, needsYouCount } from "./delegations";
import { useJobs, useHostJobs } from "./jobStore";
import { jobStatus } from "./jobs";
import { overlayCounts } from "./altOverlayCounts";
import { focusedConversation, pageKind, paneBinding } from "./paneLayout";
import { focusConversationPane, usePanes } from "./paneStore";
import { convKey } from "./convShelves";
import { peekConvView, peerView, useSide } from "./sideLayoutStore";
import { findPage, focusedShelf } from "./sideLayout";
import { sideViewFor, sideViewNow } from "./sideComponents";
import { letterKey, pageFacts, type Facts, type Totals } from "./altOverlayFacts";
import { useRailNews } from "./railNews";
import { activateAttention } from "./attentionActivate";
import { openShelfPage } from "./shelves";

function pageTotals(scope: HostScope) {
  const app = useApp.getState();
  const focus = useJobs.getState();
  const others = useHostJobs.getState().byHost;
  let approvals = 0;
  let jobs = 0;
  for (const host of scope.ids) {
    const data = hostData(app, host);
    if (data?.daemon.kind !== "connected") continue;
    approvals += data.approvals?.length ?? 0;
    const other = others[host];
    const counts = host === scope.focus ? focus.activeCounts : other?.activeCounts;
    const rows = host === scope.focus ? Object.values(focus.byId) : (other?.activeRows ?? other?.rows ?? []);
    jobs += counts?.running ?? rows.filter(j => jobStatus(j).group === "active").length;
  }
  const asks = Object.values(hostDelegations(useDelegations.getState().byKey, scope.focus));
  return new Map<string, Totals>([
    [pageKind("approvals.page"), { pending: approvals, running: 0 }],
    [pageKind("delegations.page"), { pending: needsYouCount(asks), running: asks.filter(a => delegationBucket(a) === "active").length }],
    [pageKind("jobs.page"), { pending: 0, running: jobs }],
    [pageKind("workflows.page"), overlayCounts.workflows?.(scope.focus) ?? { pending: 0, running: 0 }],
  ]);
}

function pendingCount(item?: NeedItem) {
  if (!item?.need) return 0;
  if (item.itemKeys) {
    // Only include entries already filtered for this owner by the notification centre.
    const keys = new Set(item.itemKeys);
    return needsOf(attentionOn(item.host), item.chip.id).needs.filter(n =>
      keys.has(n.itemKey) && ["approval", "ownerApproval", "review"].includes(n.kind)
    ).length;
  }
  const { reasons, count } = item.need;
  const n = reasons.filter(reason => ["approval", "confirm", "review"].includes(reason)).length;
  return n === reasons.length ? count : n;
}

export interface Hint {
  key: string;
  name: string;
  el: HTMLElement | null;
  rect: DOMRect | null;
  run(): void;
}
export interface RailPage extends Hint {
  facts: Facts;
  shared: boolean;
  current: boolean;
}
export interface Rail {
  rect: DOMRect;
  edge: string | undefined;
  body?: DOMRect;
  pages: RailPage[];
}
export interface PaneSummary {
  rect: DOMRect;
  row?: AgentRow;
  pending: number;
  delegations: number;
  alarms: number;
}
const BELL = ['[data-sidebar-foot-item="needs-you"]', "[data-tray-needs]", "[data-tray-orb]", "[data-needs-you-bell]"];
const CONTROLS = [
  '[data-window-bar="scope"] button:has(.app-logo-mark)', "[data-host-switcher]", '[data-window-bar="search"]',
  "[data-titlebar-identity]", "[data-shelf-add]", "[data-shelf-add-public]", "[data-shelf-rail-launch]",
  '[data-sidebar-foot-item="settings"]', '[data-sidebar-mode] footer button:last-child', "[data-titlebar-entry]",
  "[data-side-launcher]", "[data-side-launcher-menu]",
  // 消息搜索 beside 筛选名单 (owner 2026-12-14): a letter here; its own key (Ctrl+Shift+K) is in its name and tip.
  "[data-sidebar-message-search]",
].join(", ");

function box(el: Element | null): DOMRect | null {
  if (!el || el.closest('[inert], [hidden], [aria-hidden="true"]')) return null;
  const rect = el.getBoundingClientRect();
  return rect.height && rect.width ? rect : null;
}

// A scrolled-out button still has bounds (including under sticky project
// headers). Only draw a key if a click at the same point would reach it.
function targetBox(el: HTMLElement): DOMRect | null {
  if (el.matches(':disabled, [aria-disabled="true"]')) return null;
  const r = box(el);
  if (!r) return null;
  const hit = el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit && el.contains(hit) ? r : null;
}

export function readOverlay(doc: Document, scope: HostScope, rows: AgentRow[], needs: NeedItem[], full: boolean) {
  const panes = usePanes.getState().layout;
  const side = useSide.getState();
  const focused = focusedShelf(side.layout);
  const totals = pageTotals(scope);
  const news = useRailNews.getState().pages;
  const all = (selector: string) => [...doc.querySelectorAll<HTMLElement>(selector)];
  const first = (selector: string) => all(selector).find(el => !!targetBox(el));
  const sidebar = box(doc.querySelector("[data-sidebar-mode]"));
  const bell = BELL.map(first).find(Boolean);
  const byKey = new Map(rows.map(row => [rowKey(row), row]));
  const workspaces: PaneSummary[] = [];
  for (const el of all("[data-conv-pane], [data-conv-card]:not(:has([data-conv-pane]))")) {
    const rect = box(el);
    if (!rect || rect.width < 72 || rect.height < 32) continue;
    const id = el.dataset.convPane ?? focusedConversation(panes);
    const binding = id ? paneBinding(panes, id) : null;
    const host = binding?.hostId ?? scope.focus;
    const agent = binding?.sessionId;
    const key = agent && hostKey(host, agent);
    const row = key ? byKey.get(key) : undefined;
    const pending = pendingCount(needs.find(n => n.key === key));
    const asks = agent && agentDelegations(hostDelegations(useDelegations.getState().byKey, host), agent, 0);
    workspaces.push({ rect, row, pending, delegations: asks ? asks.mine.length + asks.toMe.length : 0,
      alarms: agent ? overlayCounts.alarms?.(host, agent) ?? 0 : 0 });
  }
  const rails: Rail[] = [];
  const hints: Hint[] = [];
  for (const nav of all("[data-shelf-rail], [data-ws-rail]")) {
    const rect = box(nav);
    if (!rect) continue;
    const pane = nav.closest<HTMLElement>("[data-ws-shelf]")?.dataset.wsShelf;
    const binding = pane && paneBinding(panes, pane);
    const peer = binding && binding.sessionId && pane !== focusedConversation(panes) ? convKey(binding.hostId, binding.sessionId) : null;
    const layout = peer ? (side.peers[peer] ? peerView(side.peers[peer], side.layout) : peekConvView(peer)) : side.layout;
    if (!layout) continue;
    const ctx = peer && binding && binding.sessionId ? sideViewFor(binding.hostId, binding.sessionId) : sideViewNow();
    const primary = !peer && nav.dataset.shelfRail === focused?.id;
    const body = box(nav.closest("[data-shelf]")?.querySelector("[data-shelf-body]") ?? null) ?? undefined;
    const buttons = [...nav.querySelectorAll<HTMLElement>("[data-shelf-page], [data-ws-rail-page]")];
    const pages = buttons.map((el, i): RailPage => {
      const id = el.dataset.shelfPage ?? el.dataset.wsRailPage!;
      const page = findPage(layout, id);
      const key = primary ? i === buttons.length - 1 ? "9" : i < 8 ? String(i + 1) : "" : "";
      return { key, el, rect: targetBox(el), shared: !!page?.shared, current: el.hasAttribute("data-shelf-page-on"),
        name: el.getAttribute("aria-label") ?? page?.name ?? "",
        facts: pageFacts(layout, id, ctx, side.tabInfo, totals, news[id] !== undefined),
        run: () => {
          if (!el.isConnected || (el.dataset.shelfPage ?? el.dataset.wsRailPage) !== id) return;
          // Focus may replace the peer rail before a synthetic click arrives.
          // Use the same synchronous handoff as WorkspaceRail.
          if (peer && pane) focusConversationPane(pane);
          if (primary || peer) openShelfPage(id);
          else el.click();
        } };
    });
    hints.push(...pages.filter(p => p.rect || full || p.key));
    // As in switchShelfPage, the last page also accepts its ordinal.
    const last = pages.at(-1);
    if (primary && last && pages.length < 9) hints.push({ ...last, key: String(pages.length), rect: null });
    rails.push({ rect, body, edge: nav.dataset.shelfRailEdge, pages });
  }
  const add = (el: HTMLElement, label?: string) => {
    const rect = targetBox(el);
    if (!rect) return;
    const name = label || el.getAttribute("aria-label") || el.dataset.tip?.split("\n")[0] || el.title || el.textContent?.trim();
    if (!name) return;
    const hint: Hint = { key: "", name, el, rect, run: () => {
      if (!targetBox(el)) return;
      if (el.closest("[data-ws-shelf]")) el.focus({ preventScroll: true });
      el.click();
    } };
    hints.push(hint);
    return hint;
  };
  const agents = new Map<string, Hint>();
  for (const el of all("[data-sidebar-mode] [data-row-key], [data-sidebar-mode] [data-now-card]:not([data-leaving])")) {
    const key = el.dataset.rowKey ?? el.dataset.nowCard!;
    const row = byKey.get(key);
    const hint = add(el, row && shownName(row));
    if (hint) agents.set(key, hint);
  }
  if (bell) add(bell);
  for (const el of all(CONTROLS)) if (el !== bell) add(el);
  if (full) for (const item of needs) {
    if (agents.has(item.key)) continue;
    const hint: Hint = { key: "", name: item.chip.name, el: null, rect: null, run: () => activateAttention(item.chip, item.need, item.host) };
    hints.push(hint);
    agents.set(item.key, hint);
  }
  const letters = hints.filter(h => !h.key);
  letters.forEach((h, i) => { h.key = letterKey(i, letters.length); });
  return { sidebar, bell: box(bell ?? null), workspaces, rails, hints, agents, needs };
}

export type OverlayModel = ReturnType<typeof readOverlay>;
