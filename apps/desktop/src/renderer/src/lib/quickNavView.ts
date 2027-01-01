// 快捷导航, React side: turns the intents (lib/settingsIntents) into rows both places show — the page 快捷导航 and the top
// of settings search — with where each one goes, why it cannot be opened now, and what a press does. A question expands
// in place into its answers; an answer about one account lists the accounts. It only leads somewhere: nothing here
// changes a setting.
import { useCallback, useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { appModules, services } from "../modules/app";
import { useModuleStatuses, useSlot } from "../modules/react";
import { sidebarOf, useApp, type SettingsTab } from "../store";
import { focusHostId } from "./hostKeys";
import { openAgentPage } from "./agentPage";
import { leaveCoveringSettings } from "./openSettings";
import { loadProfileList } from "./profileSnapshot";
import { ALL_INTENTS, type IntentGoal, type IntentGoals, type SettingsIntent } from "./settingsIntents";
import { useSettingsGateTarget } from "./settingsGateView";
import { useSettingsHost } from "./settingsHost";
import { subPageOfAnchor } from "./settingsNav";
import type { SettingsSearchDoc } from "./settingsSearch";
import { requestSettingsReveal, useSettingsSearchIndex } from "./settingsSearchView";
import { useHostScope } from "./useHostScope";

/** How many accounts a question lists before 「全部 n 个账号」. */
export const QUICK_NAV_ACCOUNTS = 8;

export interface QuickNavRow {
  /** Stable: `<intent>`, `<intent>/<answer>`, `<intent>/<answer>/<account>`. */
  id: string;
  kind: "intent" | "answer" | "account";
  label: string;
  note?: string;
  /** The page it goes to, and the full way there (tooltip). */
  at?: string;
  path?: string;
  /** Why it cannot be opened now; null = it can. */
  reason: string | null;
  /** A question (or an answer that asks for the account): whether it is expanded. */
  expanded?: boolean;
  /** Opens it (from: the pressed element), or expands / folds a question. */
  run(from?: HTMLElement | null): void;
  /** While `reason` is set: where it is put right (the module's row), if there is such a place. */
  fix?(): void;
}
export type QuickNavItem = QuickNavRow | { id: string; kind: "text"; text: string };

/** What the pure part reads (the hook passes the live values). */
export interface QuickNavContext {
  docs: readonly SettingsSearchDoc[];
  t(key: MessageKey, vars?: Record<string, string | number>): string;
  hostLabel: string;
  /** The Settings host's features are known (else it is not connected, or still being read). */
  ready: boolean;
  isOwner: boolean;
  /** The switched-off module a missing page / card belongs to. */
  offModule(page: string, anchor: string | undefined): { id: string; name: string } | null;
  /** The 项目 page can be opened. */
  projects: boolean;
  /** The open agent's name (its page is where a per-agent setting is); null: none is open. */
  agent: string | null;
}

export interface ResolvedGoal { goal: IntentGoal; at: string; path: string; reason: string | null; fixModule?: string }

function resolveOne(goal: IntentGoal, ctx: QuickNavContext): ResolvedGoal {
  const { t, docs } = ctx;
  if (goal.kind === "projects") {
    const off = ctx.projects ? null : ctx.offModule("projects.page", undefined);
    const at = t("quickNav.at.projects");
    return { goal, at, path: at, reason: ctx.projects ? null : off ? t("quickNav.off.module", { module: off.name }) : t("quickNav.off.unsupported", { host: ctx.hostLabel }), fixModule: off?.id };
  }
  if (goal.kind === "agentPage") {
    const at = t("quickNav.at.agentPage", { tab: t(`conversation.agentPage.${goal.tab}`) });
    return { goal, at, path: ctx.agent ? `${ctx.agent} › ${at}` : at, reason: ctx.agent ? null : t("quickNav.off.agent") };
  }
  const page = goal.kind === "settings" ? goal.page : "profiles";
  const anchor = goal.kind === "settings" ? goal.anchor : goal.kind === "account" ? goal.card : undefined;
  const pageDoc = docs.find((d) => d.page === page && d.anchor === null);
  const doc = anchor ? docs.find((d) => d.page === page && d.anchor === anchor) : pageDoc;
  const at = pageDoc?.pageTitle.current ?? "";
  const path = doc?.sectionTitle ? `${at} › ${doc.sectionTitle.current}` : at;
  if (doc) return { goal, at, path, reason: doc.disabled };
  // Not in the index: its module is off, the card is the host owner's, the host is not read yet, or it is too old.
  const off = ctx.offModule(page, anchor);
  if (off) return { goal, at, path, reason: t("quickNav.off.module", { module: off.name }), fixModule: off.id };
  if (pageDoc?.disabled) return { goal, at, path, reason: pageDoc.disabled };
  if (!ctx.ready) return { goal, at, path, reason: t("quickNav.off.waiting", { host: ctx.hostLabel }) };
  if (!ctx.isOwner) return { goal, at, path, reason: t("users.access.notOwnerSettings", { host: ctx.hostLabel }) };
  return { goal, at, path, reason: t("quickNav.off.unsupported", { host: ctx.hostLabel }) };
}

/** The first of `goals` that can be opened, else the first with its reason. */
export function resolveGoals(goals: IntentGoals, ctx: QuickNavContext): ResolvedGoal {
  const all = goals.map((g) => resolveOne(g, ctx));
  return all.find((r) => !r.reason) ?? all[0]!;
}

/** The agent open in the conversation, if any. */
function openAgent(s: ReturnType<typeof useApp.getState>): { hostId: string; session: SessionResource } | null {
  const id = s.selectedId;
  if (!id) return null;
  const hostId = s.selectedHost ?? focusHostId();
  const bar = sidebarOf(s, hostId);
  const session = bar?.active.find((r) => r.cutexSessionId === id) ?? bar?.retired?.find((r) => r.cutexSessionId === id);
  return session ? { hostId, session } : null;
}

function useQuickNavContext(): QuickNavContext {
  const agent = useApp((s) => { const open = openAgent(s); return open ? open.session.displayName || open.session.cutexSessionId : null; });
  const { t } = useI18n();
  const docs = useSettingsSearchIndex();
  const hostId = useSettingsHost();
  const target = useSettingsGateTarget(hostId);
  const hostLabel = useHostScope().host(hostId)?.label ?? hostId;
  const statuses = useModuleStatuses();
  const projects = useSlot("main.page").some((e) => e.item.id === "projects.page" && e.mode === "show");
  const ready = !!target.host?.featuresKnown;
  const isOwner = target.access?.isOwner ?? true;
  return useMemo(() => ({
    docs, t, hostLabel, ready, isOwner, projects, agent,
    offModule(page, anchor) {
      for (const m of appModules().modules) {
        const c = m.contributes;
        const has = anchor === undefined
          ? c?.["settings.page"]?.some((p) => p.page === page) || c?.["main.page"]?.some((p) => p.id === page)
          : c?.["settings.page"]?.some((p) => p.page === page && p.sections?.some((s) => s.anchor === anchor))
            || c?.["settings.section"]?.some((s) => s.page === page && (s.id === anchor || s.sections?.some((x) => x.anchor === anchor)));
        if (has && statuses.get(m.id)?.state.kind === "disabled") return { id: m.id, name: m.displayName ?? t(m.titleKey) };
      }
      return null;
    },
  }), [docs, t, hostLabel, ready, isOwner, projects, agent, statuses]);
}

/** Goes to `goal` (and to `account` for a card of one account's page), then shows the card as a search result does. */
function useQuickNavGo(onNavigate?: () => void) {
  const pages = useSlot("settings.page");
  return useCallback((goal: IntentGoal, account?: string, from?: HTMLElement | null) => {
    const open = useApp.getState().openSettings;
    if (goal.kind === "agentPage") {
      const agent = openAgent(useApp.getState());
      return agent ? leaveCoveringSettings(() => void openAgentPage(agent.hostId, agent.session.cutexSessionId, goal.tab), from) : undefined;
    }
    if (goal.kind === "projects") return leaveCoveringSettings(() => services.ui.openPage("projects.page", {}), from);
    if (goal.kind === "newAccount") open("profiles", { create: true });
    else if (goal.kind === "account") open("profiles", { ...(account ? { profile: account } : {}), anchor: goal.anchor });
    else {
      const sub = subPageOfAnchor(pages.find((e) => e.item.page === goal.page)?.item, goal.anchor);
      open(goal.page, sub ? { sub } : goal.focus ? { anchor: goal.focus } : undefined);
      if (goal.anchor) requestSettingsReveal(goal.anchor);
    }
    onNavigate?.();
  }, [pages, onNavigate]);
}

type Accounts = { state: "loading" } | { state: "failed" } | { state: "ready"; names: readonly string[] };

/** The accounts of the Settings host, read once a question needs them. */
function useAccounts(needed: boolean): { accounts: Accounts; retry(): void } {
  const hostId = useSettingsHost();
  const [read, setRead] = useState<{ hostId: string; accounts: Accounts } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    const done = (accounts: Accounts) => { if (live) setRead({ hostId, accounts }); };
    setRead((r) => (r?.hostId === hostId && r.accounts.state === "ready" ? r : { hostId, accounts: { state: "loading" } }));
    loadProfileList(hostId).then((list) => done(list ? { state: "ready", names: list.profiles.map((p) => p.name) } : { state: "failed" }), () => done({ state: "failed" }));
    return () => { live = false; };
  }, [needed, hostId, attempt]);
  return { accounts: read?.hostId === hostId ? read.accounts : { state: "loading" }, retry: () => setAttempt((n) => n + 1) };
}

/** What is expanded: a question, and in it the answer that asks for the account. */
export interface QuickNavOpen { intent: string | null; answer: string | null }
export const QUICK_NAV_CLOSED: QuickNavOpen = { intent: null, answer: null };

/** The page's expanded question: kept while Settings goes to a destination and back. */
export const useQuickNavOpen = create<QuickNavOpen>(() => QUICK_NAV_CLOSED);

const asksAccount = (goals: IntentGoals) => goals[0].kind === "account";
/** A question whose only answer is an account lists the accounts at once. */
const pickedAtOnce = (id: string | null) => ALL_INTENTS.find((it) => it.id === id)?.answers?.length === 1;

/** The rows of an intent, expanded as `open` says. `setOpen` gets the next state; `onNavigate` runs once a row was opened. */
export function useQuickNavRows(open: QuickNavOpen, setOpen: (next: QuickNavOpen) => void, onNavigate?: () => void): (intent: SettingsIntent) => QuickNavItem[] {
  const { t } = useI18n();
  const ctx = useQuickNavContext();
  const go = useQuickNavGo(onNavigate);
  const asking = ALL_INTENTS.find((it) => it.id === open.intent)?.answers?.filter((a) => asksAccount(a.goals)) ?? [];
  const { accounts, retry } = useAccounts(asking.some((a) => open.answer === a.id || pickedAtOnce(open.intent)));
  return (intent) => {
    const accountRows = (parent: string, goal: IntentGoal): QuickNavItem[] => {
      const row = (id: string, label: string, run: QuickNavRow["run"]): QuickNavRow => ({ id: `${parent}/${id}`, kind: "account", label, reason: null, run });
      if (accounts.state === "loading") return [{ id: `${parent}/loading`, kind: "text", text: t("quickNav.accounts.loading") }];
      if (accounts.state === "failed") return [{ id: `${parent}/failed`, kind: "text", text: t("quickNav.accounts.failed") }, row("retry", t("quickNav.accounts.retry"), retry)];
      if (!accounts.names.length) return [{ id: `${parent}/empty`, kind: "text", text: t("quickNav.accounts.empty") }, row("new", t("quickNav.login"), () => go({ kind: "newAccount" }))];
      const rows: QuickNavItem[] = accounts.names.slice(0, QUICK_NAV_ACCOUNTS).map((name) => row(`account:${name}`, name, () => go(goal, name)));
      if (accounts.names.length > QUICK_NAV_ACCOUNTS) rows.push(row("all", t("quickNav.accounts.all", { n: accounts.names.length }), () => go({ kind: "settings", page: "profiles" as SettingsTab })));
      return rows;
    };
    const goalRow = (id: string, kind: "intent" | "answer", label: MessageKey, note: MessageKey | undefined, goals: IntentGoals): QuickNavRow => {
      const to = resolveGoals(goals, ctx);
      const module = to.fixModule;
      return {
        id, kind, label: t(label), note: note && t(note), at: kind === "intent" ? to.at : to.path, path: to.path, reason: to.reason,
        run: (from) => { if (!to.reason) go(to.goal, undefined, from); },
        ...(module ? { fix: () => { useApp.getState().openSettings("modules"); requestSettingsReveal(`module-${module}`); onNavigate?.(); } } : {}),
      };
    };
    if (intent.goals) return [goalRow(intent.id, "intent", intent.label, intent.note, intent.goals)];
    const answers = intent.answers ?? [];
    const expanded = open.intent === intent.id;
    const head: QuickNavRow = {
      id: intent.id, kind: "intent", label: t(intent.label), note: intent.note && t(intent.note), reason: null, expanded,
      run: () => setOpen(expanded ? QUICK_NAV_CLOSED : { intent: intent.id, answer: null }),
    };
    if (!expanded) return [head];
    const items: QuickNavItem[] = [head];
    if (intent.ask) items.push({ id: `${intent.id}/ask`, kind: "text", text: t(intent.ask) });
    for (const a of answers) {
      const id = `${intent.id}/${a.id}`;
      const row = goalRow(id, "answer", a.label, a.note, a.goals);
      if (!asksAccount(a.goals)) { items.push(row); continue; }
      // The only answer: the accounts right under the question. (Not available: the row says why.)
      if (pickedAtOnce(intent.id) && !row.reason) { items.push(...accountRows(id, a.goals[0])); continue; }
      const picking = open.answer === a.id && !row.reason;
      items.push(row.reason ? row : { ...row, expanded: picking, run: () => setOpen({ intent: intent.id, answer: picking ? null : a.id }) });
      if (picking) items.push(...accountRows(id, a.goals[0]));
    }
    return items;
  };
}

/** Selectable: a row that can be pressed (an unavailable one with a fix leads there). */
export const quickNavSelectable = (item: QuickNavItem): item is QuickNavRow => item.kind !== "text" && (!item.reason || !!item.fix);
