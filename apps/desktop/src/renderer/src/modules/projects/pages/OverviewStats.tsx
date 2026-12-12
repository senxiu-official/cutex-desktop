// 统计 (owner 2026-12-07, was 花费; as on the phone): one quiet card on the project overview — 今天 / 7 天, the tokens and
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
import { partlyUnpriced, statsUsed, type StatsLine } from "../../../lib/projectStats";
import { openUsageFor } from "../../../lib/usageScope";
import { useArchivedForMembers, useSpendMemberResolver } from "../../../lib/spendMember";
import { SpendMemberName } from "../../../components/SpendMemberName";

type Window = "today" | "week";
const WINDOWS: readonly Window[] = ["today", "week"];
const TOP = 3;

export function StatsSection({ hostId, projectId, projectName }: { hostId: string; projectId: string; projectName: string }) {
  const { t } = useI18n();
  const stats = useProjectStats(hostId, projectId, projectName);
  const [picked, setPicked] = useState<Window | null>(null);
  const resolve = useSpendMemberResolver((stats?.members.week.length ?? 0) > 0);
  useArchivedForMembers((stats?.members.week ?? []).slice(0, TOP).map((m) => m.key), hostId);
  if (!stats) return null;
  // 今天 when anything ran today, else the week (until the owner picks).
  const win: Window = picked ?? (statsUsed(stats.today) ? "today" : "week");
  const line: StatsLine = stats[win];
  const members = stats.members[win].slice(0, TOP);
  const most = members[0]?.tokens ?? 0;
  const open = () => openUsageFor({ kind: "project", hostId, id: projectId, name: projectName });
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
  const switcher = (
    <span role="radiogroup" aria-label={t("projects.overview.stats")} className="flex rounded-full bg-surface-2 p-0.5 font-normal" data-stats-window={win}>
      {WINDOWS.map((w) => (
        <button key={w} type="button" role="radio" aria-checked={win === w} onClick={() => setPicked(w)}
          className={`rounded-full px-2 py-px text-caption ${win === w ? "bg-background text-foreground shadow-e1" : "text-muted hover:text-foreground"}`}>
          {t(w === "today" ? "projects.overview.spendToday" : "projects.overview.statsWeek")}
        </button>
      ))}
    </span>
  );
  return (
    <section data-overview-block="stats">
      <OverviewHeading title={t("projects.overview.stats")} actions={<>{switcher}<InfoMark text={t("projects.overview.statsInfo")} /></>} link={t("projects.overview.spendUsage")} onLink={open} />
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
                    <span className="w-24 min-w-0 shrink truncate"><SpendMemberName member={member} hostId={hostId} /></span>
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
          <p className="px-2 py-2 text-xs text-subtle" data-stats-empty="">{t("projects.overview.statsNoneToday")}</p>
        )}
      </OverviewCard>
    </section>
  );
}
