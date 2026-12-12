// One runtime card's data for the target host, gathered from the existing stores (no new requests, no polling).
// Pure decisions live in cardModel.ts; the cards are RuntimeCards.tsx.
import { useEffect, useRef } from "react";
import { claudeRuntimeLabel } from "../../../../shared/claudeRepin";
import { isOperationRunning, type ComponentStatus } from "../../../../shared/components";
import { RUNTIME_PRUNE_FEATURE, type InstalledRuntime, type RuntimePrunePlan, type RuntimePruneVersion } from "../../../../shared/runtimes";
import { showShelfToast } from "../../lib/shelves";
import { ACP_REPIN_FEATURE } from "../../../../shared/acpRepin";
import { acpRepinRunning, useAcpRepinStore } from "../../lib/acpRepinStore";
import { translate, type MessageKey } from "../../i18n";
import { ACP_RUNTIME_INFO, acpRuntimeOf, acpRuntimeShown, type AcpRuntime } from "../../lib/acpRuntimes";
import { CLAUDE_RUNTIME_COMPONENT, type ComponentCardState } from "../../lib/componentCard";
import { componentIndexSupported, componentIndexView, nodeRequirement, formatNodeRange, type IndexView } from "../../lib/componentExternal";
import type { HostComponents } from "../../lib/componentStore";
import { useComponentState, useHostComponents } from "../../lib/componentView";
import { splitPinnedAgents } from "../../lib/runtimeAgents";
import { useRuntimePruneStore } from "../../lib/runtimePruneStore";
import { mergeInstalledVersions, runtimeBytes } from "../../lib/runtimePruneView";
import { useHostRuntimePackages, useOutdatedClaudeRuntimeAgents } from "../../lib/runtimePackagesView";
import { useHostRuntimes } from "../../lib/runtimesStore";
import { nativeVersionText } from "../../lib/runtimeVersion";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useHostData } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { cleanupView, versionUses, type CardStatus, type CleanupView, type PrimaryAction, type RuntimeId, type VersionUse } from "./runtimeCardModel";

const COMPONENT: Record<RuntimeId, string | null> = { native: null, claude: CLAUDE_RUNTIME_COMPONENT, antigravity: ACP_RUNTIME_INFO.antigravity.component, kimi: ACP_RUNTIME_INFO.kimi.component, dsh: ACP_RUNTIME_INFO.dsh.component };
const NAME: Record<RuntimeId, string> = { native: "Codex", claude: "Claude", antigravity: ACP_RUNTIME_INFO.antigravity.label, kimi: ACP_RUNTIME_INFO.kimi.label, dsh: ACP_RUNTIME_INFO.dsh.label };
const NO_VERSIONS: readonly RuntimePruneVersion[] = [];
const lastPlans = new Map<string, RuntimePrunePlan>();

export interface RuntimeCardData {
  id: RuntimeId;
  name: string;
  hostId: string;
  /** The version new agents get (full label), null: none. */
  current: string | null;
  status: CardStatus;
  /** 「试验中」: the sentence for its tooltip. */
  experimental: MessageKey | null;
  versions: VersionUse[];
  /** Active agents on older versions the batch upgrade can move (null: this runtime has no batch upgrade yet). */
  upgradable: number | null;
  upgrading: boolean;
  /** cutex r329 acp-runtime-repin: the batch upgrade moves this ACP runtime's agents one by one (lib/acpRepinStore). */
  acpRepin: boolean;
  /** Agents on older versions (the ids the ACP batch upgrade reads; cutex decides which it can move). */
  olderAgentIds: string[];
  /** null: this host does not plan cleanup for the runtime (no capability, or not a cleanup kind). */
  cleanup: CleanupView | null;
  cleanupLoading: boolean;
  action: PrimaryAction;
  /** The technical facts for the (i) panel: label → value. */
  facts: { label: string; value: string }[];
  component: ComponentStatus | undefined;
  componentName: string | null;
  state: ComponentCardState | null;
  entry: HostComponents | null;
  index: IndexView | undefined;
}

/** Which runtimes the host shows: Codex / Claude with runtimes-view; the ACP ones as acpRuntimeShown says. */
export function useShownRuntimes(): RuntimeId[] {
  const hostId = useTargetHostId();
  const features = useTargetFeatures();
  const names = useHostComponents(hostId).list?.components.map((c) => c.name);
  const runtimes = useHostRuntimes();
  return [
    ...(runtimes ? (["native", "claude"] as const) : []),
    ...(["antigravity", "kimi", "dsh"] as const).filter((r) => acpRuntimeShown(r as AcpRuntime, features, names)),
  ];
}

function statusOf(id: RuntimeId, state: ComponentCardState | null, ready: boolean, depsReady: boolean, index: IndexView | undefined): CardStatus {
  if (!state) return ready ? { key: "ready", tone: "accent" } : { key: "waiting", tone: "neutral" };
  switch (state.kind) {
    case "waiting": return { key: "waiting", tone: "neutral" };
    case "installing": return { key: "installing", tone: "neutral", code: state.step };
    case "missing": case "notInManifest": case "sourceOnly": case "unmanaged": return { key: "notInstalled", tone: "attention" };
    case "needsUser": return { key: "needsUser", tone: "attention", code: state.external?.issues[0]?.code ?? null };
    case "updateCutex": case "askOwner": return { key: "updateCutex", tone: "attention" };
    case "degraded": return { key: "error", tone: "danger", code: state.error };
    case "readError": return { key: "error", tone: "danger", code: state.error };
    case "unknown": return { key: "unknown", tone: "neutral", code: state.state };
    case "restartPending": case "unsupportedPlatform": return { key: "unknown", tone: "neutral", code: state.kind };
    default:
      if (index?.yanked) return { key: "yanked", tone: "danger" };
      if (!depsReady) return { key: "needsDeps", tone: "attention" };
      return ready || id !== "native" ? { key: "ready", tone: "accent" } : { key: "waiting", tone: "neutral" };
  }
}

function actionOf(id: RuntimeId, state: ComponentCardState | null, entry: HostComponents | null, index: IndexView | undefined, indexOn: boolean): PrimaryAction {
  if (id === "native") return { kind: "backend" };
  if (!state || state.kind === "waiting") return { kind: "busy" };
  if (state.kind === "installing" || state.kind === "restartPending") return { kind: "busy" };
  if (state.kind === "missing") return { kind: "install" };
  if (state.kind !== "body") return { kind: "view" };
  if (index?.yanked?.safe) return { kind: "useSafe", version: index.yanked.safe };
  if (index?.offer.kind === "adapterUpdate") return { kind: "update", version: index.offer.version };
  if (!indexOn || !index) return { kind: "none" };
  return { kind: "check", running: isOperationRunning(entry?.list?.indexOperation ?? null) };
}

export function useRuntimeCard(id: RuntimeId): RuntimeCardData {
  const hostId = useTargetHostId();
  const features = useTargetFeatures();
  const data = useHostData(hostId);
  const host = useHostRuntimes();
  const componentName = COMPONENT[id];
  // Codex has no component: the hook still runs (fixed hook order) on Claude's name and is ignored.
  const comp = useComponentState(hostId, componentName ?? CLAUDE_RUNTIME_COMPONENT, { active: true });
  const state = componentName ? comp.state : null;
  const entry = componentName ? comp.entry : null;
  const component = componentName ? entry?.list?.components.find((c) => c.name === componentName) : undefined;
  const plan = useRuntimePruneStore((s) => s.byHost[hostId]);
  const packages = useHostRuntimePackages();
  const claudeOutdated = useOutdatedClaudeRuntimeAgents();
  const sidebar = data?.sidebar;

  // The installed list: runtimes-view for Codex / Claude (Claude also with versions only the component lists), the
  // component's versions for the ACP runtimes (cutex reports one count there: no active / archived split).
  const view = host?.view;
  const base: readonly InstalledRuntime[] = id === "native" ? view?.native ?? []
    : id === "claude" ? (view ? mergeInstalledVersions(view.claude, component?.versions) : [])
    : (component?.versions ?? []).map((v) => ({ release: v.version, version: null, sha256Prefix: null, path: null, selected: v.version === component?.selected, missing: false, agentCount: v.pinnedBy, agents: [], activeAgentCount: v.activeAgentCount ?? null, archivedAgentCount: v.archivedAgentCount ?? null }));
  const label = (r: InstalledRuntime) => id === "native" ? (r.verificationPending ? r.version || r.release : nativeVersionText(r.version, r.sha256Prefix, translate("runtimes.unknownVersion")))
    : id === "claude" ? claudeRuntimeLabel({ release: r.release, displayVersion: r.version })
    : r.release;
  const split = base.map((r) => {
    const s = splitPinnedAgents(r, sidebar);
    return { ...r, activeCount: s.agentCount, archivedCount: s.archivedCount ?? 0, activeAgents: s.agents };
  });
  const versions = versionUses(split, label);
  const selected = base.find((r) => r.selected);
  const current = selected ? label(selected) : component?.selected ?? null;

  const index = componentIndexSupported(features) ? componentIndexView(component) : undefined;
  const dsh = id === "dsh" ? component?.dsh : undefined;
  const kimi = id === "kimi" ? component?.kimi : undefined;
  const depsReady = dsh ? dsh.node.ready : kimi?.node ? kimi.node.ready : true;
  const ready = !!selected && !selected.missing;
  const status = statusOf(id, state, ready, depsReady, index);

  const pruneOn = data?.daemon.kind === "connected" && !!data.features.has(RUNTIME_PRUNE_FEATURE) && (id !== "antigravity" || !!plan?.plan?.versions.some((v) => (v.kind as string) === "antigravity"));
  // A reload clears the store's plan until the answer comes; the card keeps showing the last one meanwhile (no row change on 刷新).
  if (plan?.plan) lastPlans.set(hostId, plan.plan);
  const shownPlan = plan?.plan ?? (plan?.loading ? lastPlans.get(hostId) ?? null : null);
  const cleanup = pruneOn && shownPlan ? cleanupView(shownPlan.versions.filter((v) => v.kind === id)) : pruneOn ? cleanupView(NO_VERSIONS) : null;

  const nativeOutdated = packages?.view?.agents.length ?? 0;
  const acpRepin = id !== "native" && id !== "claude" && !!features?.has(ACP_REPIN_FEATURE);
  // Component versions carry counts, not agents: the ACP batch reads every active agent of this runtime and cutex says which can move.
  const olderAgentIds = id === "native" || id === "claude" ? versions.filter((v) => !v.current).flatMap((v) => v.agents.map((a) => a.id))
    : (sidebar?.active ?? []).filter((s) => s.lifecycle !== "retired" && acpRuntimeOf({ protocol: s.native?.schema?.protocol, backend: s.runtime?.backend, bound: s.launchBinding?.runtime }) === id).map((s) => s.cutexSessionId);
  const olderActive = versions.filter((v) => !v.current).reduce((n, v) => n + v.active, 0);
  const acpRunning = useAcpRepinStore((s) => acpRepinRunning(s, hostId, id));
  const upgradable = id === "native" ? (packages ? nativeOutdated : null) : id === "claude" ? (claudeOutdated.length || (packages ? 0 : null)) : acpRepin ? olderActive : null;
  const upgrading = acpRepin ? acpRunning : !!packages?.starting || !!packages?.view?.activeRun;

  // Technical facts: the (i) panel, never the card body.
  const facts: { label: string; value: string }[] = [];
  const fact = (key: MessageKey, value: string | null | undefined) => { if (value) facts.push({ label: translate(key), value }); };
  if (id === "native") fact("runtimes.card.fact.deps", translate("runtimes.nativeDependency"));
  if (id === "claude") {
    const python = Number(/claude-r(\d+)/.exec(selected?.release ?? "")?.[1]) >= 28;
    fact("runtimes.card.fact.deps", translate(python ? "runtimes.bundledPython" : "runtimes.pythonUnknown"));
    fact("runtimes.card.fact.cli", selected?.cliVersion ?? component?.claudeCli?.bundled.version ?? null);
    fact("runtimes.card.fact.sdk", selected?.sdkVersion ?? null);
    fact("runtimes.card.fact.release", selected?.release ?? null);
  }
  if (id === "dsh" || id === "kimi") {
    const node = nodeRequirement(component, dsh?.node ?? kimi?.node);
    fact("runtimes.card.fact.node", node ? `${node.range ? formatNodeRange(node.range) : `≥ ${node.minimum}`} · ${node.version ?? translate("runtimes.nodeVersionUnknown")}` : null);
    fact("runtimes.card.fact.cliVersion", kimi ? `Kimi Code ${kimi.version}` : dsh ? `DSH ${dsh.version}` : null);
    if (kimi) fact("runtimes.card.fact.permission", translate("kimi.permission.runtime"));
  }
  if (id === "antigravity") {
    fact("runtimes.card.fact.deps", translate("runtimes.antigravityDependency"));
    fact("runtimes.card.fact.permission", translate("antigravity.permission.runtime"));
  }
  if (id !== "native") fact("runtimes.card.fact.usage", translate(id === "claude" ? "runtimes.card.claudeUsage" : id === "dsh" ? "runtimes.dshUsage" : id === "kimi" ? "runtimes.kimiUsage" : "runtimes.antigravityUsage"));
  if (selected?.path) fact("runtimes.card.fact.path", selected.path);
  if (index) {
    const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
    fact("runtimes.card.fact.source", [index.source, index.sequence !== null ? `#${index.sequence}` : null, index.channel].filter(Boolean).join(" · "));
    fact("runtimes.card.fact.published", when(index.publishedAt));
    fact("runtimes.card.fact.fetched", when(index.fetchedAt));
  }

  const experimental = id === "native" || id === "claude" ? null : ACP_RUNTIME_INFO[id].notRecommended ? ACP_RUNTIME_INFO[id].notRecommendedText : null;
  return {
    id, name: NAME[id], hostId, current, status, experimental, versions, upgradable, upgrading, acpRepin, olderAgentIds,
    cleanup, cleanupLoading: !!plan?.loading, action: actionOf(id, state, entry, index, componentIndexSupported(features)),
    facts, component, componentName, state, entry, index,
  };
}

/** Bytes for the cleanup row. */
export const reclaimText = (c: CleanupView) => (c.estimated && c.bytes > 0 ? translate("runtimes.prune.atLeast", { size: runtimeBytes(c.bytes) }) : runtimeBytes(c.bytes));

/**
 * Transient outcomes as a toast (owner rule: no lasting result box): a component operation's result for this card, and an
 * index check it started. `entry.results[name]` changes identity once per outcome.
 */
export function useOutcomeToasts(card: RuntimeCardData): void {
  const result = card.componentName ? card.entry?.results?.[card.componentName] : undefined;
  const seen = useRef(result);
  useEffect(() => {
    if (!result || result === seen.current) return;
    seen.current = result;
    const r = result.result;
    const version = r.version ?? "—";
    const text = r.selected ? translate("runtimes.card.toast.selected", { name: card.name, version })
      : r.outcome === "ready" ? translate("runtimes.card.toast.ready", { name: card.name, version })
      : translate("runtimes.card.toast.other", { name: card.name, outcome: r.outcome, version });
    cardToast(text, r.selected || r.outcome === "ready" ? "info" : "error");
  }, [result, card.name]);
}

/** An outcome toast: the window's one toast (lib/shelves), shown over Settings too (`notify` shows in the conversation). */
export function cardToast(text: string, _tone: "info" | "error" = "info"): void {
  showShelfToast(text);
}
