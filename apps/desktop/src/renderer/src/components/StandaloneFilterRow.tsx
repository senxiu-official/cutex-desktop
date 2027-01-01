// The 独立智能体 group's filter row (owner 2026-11-30; lib/standaloneFilter): 全部 · 我创建的 · each 个人助理 (its face and
// name) that created agents in the group, under the group's header while it is open. Shown only when some agent there was
// made by a PA; the choice stays per group. And the small face on a row an assistant created (「由岸宝创建」).
import type { KeyboardEvent } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useAgentAvatar } from "../lib/agentAvatar";
import { paAgentOf, usePaAgentsVersion, type PaAgentEntry } from "../lib/paNames";
import { setStandaloneFilter } from "../lib/prefs";
import { creatorAssistant, type StandaloneFilter, type StandaloneFilterOptions } from "../lib/standaloneFilter";
import type { AgentRow } from "../lib/sidebar";
import { ownerWindowOf } from "../lib/ownerWindow";
import { Avatar } from "./Avatar";


const CHIP = "press flex h-5 max-w-full min-w-0 shrink-0 items-center gap-1 rounded-full px-1.5 text-caption/[inherit] focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none";
const ON = "bg-surface-2 font-medium text-foreground";
const OFF = "text-subtle hover:bg-surface-2/60 hover:text-foreground";

export function StandaloneFilterRow({ hostId, groupId, options, filter, className = "" }: { hostId: string; groupId: string; options: StandaloneFilterOptions; filter: StandaloneFilter; className?: string }) {
  const { t } = useI18n();
  const pick = (f: StandaloneFilter) => setStandaloneFilter(hostId, groupId, f);
  const chips: { key: StandaloneFilter; label: string; tip: string; pa?: PaAgentEntry }[] = [
    { key: "all", label: t("sidebar.standaloneFilter.all"), tip: t("sidebar.standaloneFilter.allTip", { count: options.all }) },
    { key: "owner", label: t("sidebar.standaloneFilter.mine"), tip: t("sidebar.standaloneFilter.mineTip", { count: options.owner }) },
    ...options.assistants.map(({ entry, count }) => ({ key: `pa:${entry.assistantId}` as StandaloneFilter, label: entry.name, tip: t("sidebar.standaloneFilter.paTip", { name: entry.name, count }), pa: entry })),
  ];
  // ←/→ move between the chips (one Tab stop: the chosen one).
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const at = chips.findIndex((c) => c.key === filter);
    const next = chips[(at + (e.key === "ArrowRight" ? 1 : chips.length - 1)) % chips.length]!;
    e.preventDefault();
    e.stopPropagation();
    pick(next.key);
    const row = e.currentTarget;
    ownerWindowOf(row).requestAnimationFrame(() => (row.querySelector(`[data-standalone-filter="${CSS.escape(next.key)}"]`) as HTMLElement | null)?.focus());
  };
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-0.5 py-0.5 pr-1 pl-5 ${className}`} role="radiogroup" aria-label={t("sidebar.standaloneFilter.label")} onKeyDown={onKey} data-standalone-filters="">
      {chips.map((c) => {
        const on = c.key === filter;
        return (
          <button key={c.key} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={`${CHIP} ${on ? ON : OFF}`} data-tip={c.tip} data-standalone-filter={c.key} onClick={() => pick(c.key)}>
            {c.pa && <PaFace entry={c.pa} size={14} />}
            <span className="truncate">{c.label}</span>
          </button>
        );
      })}
      {/* (i): the app's tip (lib/tips), drawn beside the sidebar instead of clipped inside it. */}
      <span tabIndex={0} role="img" aria-label={t("sidebar.standaloneFilter.info")} data-tip={t("sidebar.standaloneFilter.info")} className="flex size-5 shrink-0 items-center justify-center rounded-full text-subtle hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none" data-standalone-filter-info="">
        <Icon name="info" size="xs" />
      </span>
    </div>
  );
}

function PaFace({ entry, size }: { entry: PaAgentEntry; size: number }) {
  const avatar = useAgentAvatar(entry.sessionId);
  return <Avatar name={entry.name} avatar={avatar} seed={entry.sessionId ?? entry.assistantId} size={size} />;
}

/** The small face of the 个人助理 that created this agent (none for agents others made, or a PA's own agent). */
export function CreatorAssistantMark({ hostId, row }: { hostId: string; row: AgentRow }) {
  const { t } = useI18n();
  usePaAgentsVersion((s) => s.version);
  const pa = creatorAssistant(row.session, hostId);
  if (!pa || paAgentOf(hostId, row.id)) return null;
  return (
    <span className="inline-flex shrink-0 items-center" data-tip={t("sidebar.createdByAssistant", { name: pa.name })} aria-label={t("sidebar.createdByAssistant", { name: pa.name })} data-created-by-assistant={pa.assistantId}>
      <PaFace entry={pa} size={12} />
    </span>
  );
}
