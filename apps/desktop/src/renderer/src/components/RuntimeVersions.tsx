import { RuntimeCleanup } from "./RuntimeCleanup";
import { useTargetHostId } from "../lib/targetHost";
import { useHostData } from "../lib/useHostScope";
import { useRuntimePruneStore } from "../lib/runtimePruneStore";
import { mergeRuntimePruneVersions } from "../lib/runtimePruneView";
import { RUNTIME_PRUNE_FEATURE } from "../../../shared/runtimes";
import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { InstalledRuntime } from "../../../shared/runtimes";
import { useI18n } from "../i18n";
import { InfoTip, Section } from "./settings/Form";
import { Tag } from "./Tag";
import { AgentLink } from "./AgentLink";
import { claudeVersionDetails, nativeVersionText, runtimeRowLabel, runtimeTwins, twinSuffix } from "../lib/runtimeVersion";
import { pinnedOnlyByArchived, splitPinnedAgents } from "../lib/runtimeAgents";
import { useArchivedAgents } from "../lib/useArchivedAgents";
import type { PinnedAgent } from "../../../shared/runtimes";
import type { SidebarSnapshot } from "../../../shared/ipc";

/** Shared presentation only; host stores supply all runtime state. */
export function RuntimeGroup({ hostId: suppliedHost, kind, title, titleInfo, list, currentVersion, status, dependencies, children }: { hostId?: string; kind: "native" | "claude" | "dsh" | "kimi" | "antigravity" | "acp"; title: string; /** An (i) after the title (Codex: 由 cute-codex 提供能力). */ titleInfo?: ReactNode; list: readonly InstalledRuntime[]; currentVersion?: string | null; status?: ReactNode; dependencies?: ReactNode; children?: ReactNode }) {
  const { t } = useI18n();
  const targetHost = useTargetHostId();
  const hostId = suppliedHost ?? targetHost;
  const data = useHostData(hostId);
  useArchivedAgents(hostId);
  const plan = useRuntimePruneStore(s => s.byHost[hostId]?.plan);
  const pruneEnabled = kind !== "acp" && data?.daemon.kind === "connected" && data.features.has(RUNTIME_PRUNE_FEATURE);
  if (pruneEnabled)
    list = mergeRuntimePruneVersions(list, plan?.versions.filter(v => v.kind === kind) ?? []);
  const current = list.find(r => r.selected);
  // Until cutex has checked the files (verificationPending), the folder name stands in for an unknown version.
  const version = current && kind === "native" && current.verificationPending ? current.version || current.release
    : current && kind === "native"
    ? nativeVersionText(current.version, current.sha256Prefix, t("runtimes.unknownVersion"))
    : current?.version || current?.release || currentVersion;
  // Claude by its display version (cutex r309): the CLI / SDK versions and the release folder go in the (i).
  const currentDetails = kind === "claude" && current ? claudeVersionDetails(current, t) : null;
  const unused = list.filter(r => !r.selected && !r.missing && r.agentCount === 0);
  // Owner 2026-12-01: old versions only archived agents still pin fold into one closed row like the unused ones; the
  // current version and versions active agents use stay rows of their own.
  // Or as cutex says it (`runtime-prune-archived-pins-v1`: the plan's `pinned_archived_only`), when the counts don't.
  const planArchived = new Set((pruneEnabled ? plan?.versions ?? [] : []).filter(v => v.kind === kind && v.blockedReasons.includes("pinned_archived_only")).map(v => v.release));
  const archivedOnly = list.filter(r => !r.selected && !r.missing && r.agentCount > 0 && (pinnedOnlyByArchived(r, data?.sidebar) || planArchived.has(r.release)));
  const visible = list.filter(r => (r.selected || r.missing || r.agentCount > 0) && !archivedOnly.includes(r));
  // Owner 2026-12-09: old versions active agents still use are one group of their own (open: something to upgrade),
  // after the current version; a version whose files are gone stays a row of its own with its 文件已删除.
  const inUse = visible.filter(r => !r.selected && !r.missing);
  const top = visible.filter(r => !inUse.includes(r));
  const twins = runtimeTwins(list, kind === "native", t("runtimes.unknownVersion"));
  const row = (r: InstalledRuntime, lists?: SidebarSnapshot | null) => <RuntimeRow key={`${r.release}:${r.sha256Prefix ?? ""}`} hostId={hostId} runtime={r} native={kind === "native"} lists={lists} twin={twins.has(r)} />;
  return <Section title={titleInfo ? <span className="inline-flex items-center">{title}{titleInfo}</span> : title}>
    <div data-runtime-group={title} className="min-w-0 space-y-3 py-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-xs text-muted">{version ? <>{t("runtimes.current")} <strong className="font-mono font-medium break-all text-foreground">{version}</strong>{currentDetails && <InfoTip id={`runtime-current-${kind}`}>{currentDetails}</InfoTip>}</> : t("runtimes.noCurrent")}</p>
        {status}
      </div>
      {dependencies && <div className="space-y-1 text-xs leading-relaxed text-subtle">{dependencies}</div>}
      {top.length > 0 && <ul className="divide-y divide-border/60">{top.map(r => row(r, data?.sidebar))}</ul>}
      {inUse.length > 0 && <details open className="border-t border-border/60 pt-2" data-in-use-runtimes=""><summary className="cursor-pointer text-xs text-muted hover:text-foreground">{t("runtimes.oldInUse", { n: inUse.length })}<span onClick={e => e.preventDefault()}><InfoTip id={`runtime-old-in-use-${kind}`}>{t(kind === "native" || kind === "claude" ? "runtimes.oldInUseInfo" : "runtimes.oldInUseInfoOther")}</InfoTip></span></summary><ul className="mt-2 divide-y divide-border/60">{inUse.map(r => row(r, data?.sidebar))}</ul></details>}
      {archivedOnly.length > 0 && <details className="border-t border-border/60 pt-2" data-archived-only-runtimes=""><summary className="cursor-pointer text-xs text-muted hover:text-foreground">{t("runtimes.archivedOnly", { n: archivedOnly.length })}<span onClick={e => e.preventDefault()}><InfoTip id={`runtime-archived-only-${kind}`}>{t("runtimes.archivedOnlyInfo")}</InfoTip></span></summary><ul className="mt-2 divide-y divide-border/60">{archivedOnly.map(r => row(r, data?.sidebar))}</ul></details>}
      {unused.length > 0 && <details className="border-t border-border/60 pt-2" data-unused-runtimes=""><summary className="cursor-pointer text-xs text-muted hover:text-foreground">{t(pruneEnabled ? "runtimes.unreferenced" : "runtimes.unused", { n: unused.length })}</summary><ul className="mt-2 divide-y divide-border/60">{unused.map(r => row(r))}</ul></details>}
      {kind !== "acp" && kind !== "antigravity" && <RuntimeCleanup key={`${hostId}:${kind}`} hostId={hostId} kind={kind} archivedOnly={new Set(archivedOnly.map(r => r.release))} />}
      {children}
    </div>
  </Section>;
}

function AgentNames({ agents, more, hostId }: { agents: readonly PinnedAgent[]; more: number; hostId?: string }) {
  const { t, locale } = useI18n();
  return <>{agents.map((a, i) => <span key={a.id}>{i > 0 ? locale.startsWith("zh") ? "、" : ", " : ""}<AgentLink id={a.id} name={a.name} hostId={hostId} quietUnknown /></span>)}{more > 0 && <span> · {t("runtimes.moreAgents", { n: more })}</span>}</>;
}

/** 「未登记的构建（r177 目录）· 」: the folder is the only name such a build has (the release label is its folder). */
function unregisteredLabel(r: InstalledRuntime, t: ReturnType<typeof useI18n>["t"]): string {
  const label = r.release && r.release !== r.sha256Prefix ? t("runtimes.unregisteredIn", { dir: r.release }) : t("runtimes.unregistered");
  return label.endsWith("）") ? `${label}· ` : `${label} · `;
}

function RuntimeRow({ hostId, runtime: r, native, lists, twin }: { hostId?: string; runtime: InstalledRuntime; native: boolean; lists?: SidebarSnapshot | null; twin?: boolean }) {
  const { t } = useI18n();
  const suffix = twin ? twinSuffix(r, runtimeRowLabel(r, native, t("runtimes.unknownVersion"))) : null;
  const details = native ? null : claudeVersionDetails(r, t);
  const [open, setOpen] = useState(false);
  const expandable = r.agentCount > 0 && r.agents.length > 0;
  const Chevron = open ? ChevronDown : ChevronRight;
  const pinned = splitPinnedAgents(r, lists);
  const archived = pinned.archivedCount ?? 0;
  const shown = pinned.agents.slice(0, 60);
  const shownArchived = pinned.archived.slice(0, 60);
  const headline = !archived ? t("runtimes.agents", { n: r.agentCount })
    : pinned.agentCount > 0 ? t("runtimes.agentsSplit", { n: pinned.agentCount, archived })
    : t("runtimes.agentsAllArchived", { n: archived });
  return <li className="py-1">
    <button disabled={!expandable} aria-expanded={expandable ? open : undefined} onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-start gap-x-2 gap-y-1 rounded py-1 text-left text-xs enabled:hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none">
      <span className="flex min-w-0 flex-1 basis-36 items-start gap-2"><span className="mt-0.5 flex w-3.5 shrink-0 justify-center text-subtle">{expandable && <Chevron size={13} />}</span>{r.verificationPending
        // cutex has not checked the files yet: no SHA and no 「未登记」 / 「未知版本」 as a finding, only the name and a quiet hint.
        ? <span className="min-w-0 font-mono break-all text-foreground" title={r.path ?? undefined} data-tip={details ?? undefined}>{r.version || r.release}</span>
        : native && !r.version && r.sha256Prefix
        // A build cutex's version registry does not know (EVA r177: the file's SHA no longer matches its entry).
        ? <span className="min-w-0 break-all text-foreground" title={r.path ?? undefined} data-tip={t("runtimes.unregisteredHint")} data-unregistered-build="">{unregisteredLabel(r, t)}<span className="font-mono">{r.sha256Prefix}</span></span>
        : <span className="min-w-0 font-mono break-all text-foreground" title={r.path ?? undefined} data-tip={details ?? undefined} data-runtime-details={details ? "" : undefined}>{native ? nativeVersionText(r.version, r.sha256Prefix, t("runtimes.unknownVersion")) : r.version || r.release}</span>}</span>
      {suffix && <span className="shrink-0 font-mono text-subtle" data-runtime-twin="" data-tip={t("runtimes.twinHint")}>{suffix}</span>}
      {r.verificationPending && <span className="shrink-0 text-subtle" data-verification-pending="" data-tip={t("runtimes.verificationPendingHint")}>{t("runtimes.verificationPending")}</span>}
      {r.selected && <Tag tone="accent">{t("runtimes.selected")}</Tag>}
      {r.missing && <Tag tone="attention" title={t("runtimes.missingHint")}>{t("runtimes.missing")}</Tag>}
      <span className="ml-auto shrink-0 text-muted" data-tip={archived ? t("runtimes.archivedHint") : undefined}>{headline}</span>
    </button>
    {open && expandable && <div className="pl-[1.375rem] text-xs leading-relaxed break-words text-muted select-text">
      {(shown.length > 0 || pinned.agentCount > 0) && <p><AgentNames agents={shown} hostId={hostId} more={Math.max(0, pinned.agentCount - shown.length)} /></p>}
      {archived > 0 && <details data-archived-agents=""><summary className="cursor-pointer text-subtle hover:text-foreground">{t("runtimes.archivedAgents", { n: archived })}</summary><p><AgentNames agents={shownArchived} hostId={hostId} more={Math.max(0, archived - shownArchived.length)} /></p></details>}
    </div>}
  </li>;
}
