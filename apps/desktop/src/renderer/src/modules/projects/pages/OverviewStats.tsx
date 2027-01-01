// 统计 (owner 2026-12-07, was 花费; as on the phone): one quiet card on the project overview — 今天 / 7 天 / 30 天 / 全部
// (owner 2026-12-14; the host's own days, 全部 back to its first recorded day), the tokens and
// the estimated spend in big numbers, input (cached) · output · turns under them, and the three members that used the
// most tokens with a thin bar. Tokens come first when part of the window has no price (the amount leaves that part
// out). Data: the host's usage ledger (lib/spend useProjectStats, lib/projectStats). Clicking opens the 用量 page for
// the project (a member: for that member). A member's name comes from the agent lists (lib/spendMember; an unknown
// session ID reads 未知成员, its ID in the tooltip).
import { useState } from "react";
import { moneyText, tokensText } from "@cutex-desktop/cutex-client/spend";
import { useI18n } from "../../../i18n";
import { OverviewCard, OverviewHeading } from "../../../components/OverviewSection";
import { InfoMark } from "../../../components/InfoMark";
import { useProjectStats } from "../../../lib/spend";
import { partlyUnpriced, STATS_WINDOWS, statsUsed, type StatsLine, type StatsWindow } from "../../../lib/projectStats";
import type { MessageKey } from "../../../i18n";
import { openUsageFor } from "../../../lib/usageScope";
import { useArchivedForMembers, useSpendMemberResolver } from "../../../lib/spendMember";
import { SpendMemberName } from "../../../components/SpendMemberName";

const TOP = 3;
const WINDOW_LABEL: Record<StatsWindow, MessageKey> = {
  today: "projects.overview.spendToday",
  week: "projects.overview.statsWeek",
  month: "projects.overview.statsMonth",
  all: "projects.overview.statsAll",
};

export function StatsSection({ hostId, projectId, projectName }: { hostId: string; projectId: string; projectName: string }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<StatsWindow | null>(null);
  // 30 天 / 全部 read the settled days before the recent 7 (kept per host; lib/spend).
  const stats = useProjectStats(hostId, projectId, projectName, picked === "month" || picked === "all");
  // 今天 when anything ran today, else the week, else (nothing in 7 days) 全部 (until the owner picks).
  const win: StatsWindow = picked ?? (!stats || statsUsed(stats.lines.today) ? "today" : statsUsed(stats.lines.week) ? "week" : "all");
  const shown = stats?.members[win] ?? [];
  const resolve = useSpendMemberResolver(shown.length > 0);
  useArchivedForMembers(shown.slice(0, TOP).map((m) => m.key), hostId);
  if (!stats) return null;
  const line: StatsLine | undefined = stats.lines[win];
  const members = shown.slice(0, TOP);
  const most = members[0]?.tokens ?? 0;
  const open = () => openUsageFor({ kind: "project", hostId, id: projectId, name: projectName });
  const info = [t("projects.overview.statsInfo"), t("projects.overview.statsRangeInfo"), ...(stats.since ? [t("projects.overview.statsSince", { day: stats.since })] : [])].join(" ");
  const switcher = (
    <span role="radiogroup" aria-label={t("projects.overview.stats")} className="flex shrink-0 whitespace-nowrap rounded-full bg-surface-2 p-0.5 font-normal" data-stats-window={win}>
      {STATS_WINDOWS.map((w) => (
        <button key={w} type="button" role="radio" aria-checked={win === w} onClick={() => setPicked(w)}
          className={`shrink-0 rounded-full px-2 py-px text-caption ${win === w ? "bg-background text-foreground shadow-e1" : "text-muted hover:text-foreground"}`}>
          {t(WINDOW_LABEL[w])}
        </button>
      ))}
    </span>
  );
  const heading = <OverviewHeading title={t("projects.overview.stats")} actions={<>{switcher}<InfoMark text={info} /></>} link={t("projects.overview.spendUsage")} onLink={open} />;
  // 30 天 / 全部 before the past has been read.
  if (!line)
    return (
      <section data-overview-block="stats">
        {heading}
        <OverviewCard>
          <p className="px-2 py-2 text-xs text-subtle" data-stats-loading="">{t("projects.overview.statsLoading")}</p>
        </OverviewCard>
      </section>
    );
  const unpriced = partlyUnpriced(line);
  const money = line.cost !== null ? moneyText(line.cost, stats.currency) : null;
  const tokens = (
    <span className="min-w-0" data-stats-big="tokens">
      <span className="block text-xs text-subtle">{t("projects.overview.statsTokens")}</span>
      <span className="block truncate text-base font-semibold tabular-nums" data-stats="tokens">{tokensText(line.tokens)}</span>
    </span>
  );
  const spend = (
    <span className="min-w-0" data-stats-big="spend">
      <span className="flex items-center gap-1 text-xs text-subtle">
        {t("projects.overview.statsSpend")}
        {unpriced && (
          <span className="inline-flex items-center gap-0.5 text-warn" data-spend-unpriced="">
            {t(money ? "projects.overview.spendUnpriced" : "projects.overview.statsNoPrice")}
            <InfoMark text={t("projects.overview.spendUnpricedInfo")} />
          </span>
        )}
      </span>
      <span className={`block truncate text-base font-semibold tabular-nums ${unpriced ? "text-muted" : ""}`} data-stats="spend">
        {money ? (unpriced ? t("projects.overview.statsAtLeast", { amount: money }) : money) : "—"}
      </span>
    </span>
  );
  const parts = [
    t("projects.overview.statsInput", { n: tokensText(line.input) }) + (line.cached > 0 ? t("projects.overview.statsCached", { n: tokensText(line.cached) }) : ""),
    t("projects.overview.statsOutput", { n: tokensText(line.output) }),
    ...(line.turns > 0 ? [t(line.turns === 1 ? "projects.overview.statsTurns.one" : "projects.overview.statsTurns", { n: line.turns })] : []),
  ];
  return (
    <section data-overview-block="stats">
      {heading}
      <OverviewCard>
        {statsUsed(line) ? (
          <>
            <button onClick={open} className="press block w-full rounded-lg px-2 pt-1.5 pb-1 text-left hover:bg-surface-2/60" data-stats-totals="">
              {/* Tokens lead when the amount leaves part of the window out. */}
              <span className="grid grid-cols-2 gap-2">{unpriced || !money ? <>{tokens}{spend}</> : <>{spend}{tokens}</>}</span>
              <span className="mt-1 block truncate text-xs text-subtle tabular-nums" data-stats-split="" title={t("projects.overview.statsSplitHint", { reasoning: tokensText(line.reasoning), requests: line.requests })}>
                {parts.join(" · ")}
              </span>
            </button>
            {members.length > 0 && (
              <div className="mt-0.5 border-t border-border pt-0.5" data-stats-members="">
                {members.map((m) => {
                  const member = resolve(m.key, m.name, hostId);
                  return (
                  <button key={m.key} onClick={() => openUsageFor({ kind: "agent", hostId, id: m.key, name: member.name ?? t("mention.agentUnknownMember") })} className="press flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-surface-2/60" data-spend-member={m.key}>
                    {/* w-28: the avatar's 16px + gap come out of the bar, not the name (docs/ui/identity.md C4). */}
                    <span className="w-28 min-w-0 shrink truncate"><SpendMemberName member={member} hostId={hostId} /></span>
                    <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                      <span className="block h-full rounded-full bg-accent/60" style={{ width: `${most > 0 ? Math.max(4, Math.round((m.tokens / most) * 100)) : 0}%` }} />
                    </span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">{tokensText(m.tokens)}</span>
                  </button>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <p className="px-2 py-2 text-xs text-subtle" data-stats-empty="">{t(win === "today" ? "projects.overview.statsNoneToday" : "projects.overview.statsNone")}</p>
        )}
      </OverviewCard>
    </section>
  );
}
