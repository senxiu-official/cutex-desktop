// The quota popover's two insight lines (design 052 §5): a window's forecast (lib/quotaForecast) and
// 「谁在用」 — the top agents of a Claude account's window (lib/quotaAttribution, capability
// `quota-attribution`; every figure approximate, 约). Clicking an agent opens it.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { QuotaAttribution } from "../../../shared/quotaAttribution";
import { useI18n } from "../i18n";
import { useArchivedForMembers, useSpendMemberResolver } from "../lib/spendMember";
import { shareText, summarizeAttribution, TOP_AGENTS, type AttributionLine } from "../lib/quotaAttribution";
import { forecastShort, forecastText, forecastTone, type QuotaForecast } from "../lib/quotaForecast";
import { Avatar } from "./Avatar";
import { InfoMark } from "./InfoMark";
import { MenuFlyout } from "./MenuFlyout";
import { FloatHead } from "./MenuParts";
import { MENU_ROW, menuRow } from "../lib/menuRow";
import { sideListFits, SideListPanel, useSideList } from "./SideList";

const TONE = { danger: "text-danger-text", warn: "text-warn-text", muted: "text-subtle" } as const;

/**
 * One window's forecast as a short conclusion (owner 2026-12-18, direction A): 「约 周日 22:26 用完」 (warn / danger) or
 * 「够用到重置」 / 「本周够用」 (quiet). What it rests on (「按过去 3 天的日均…（周三 04:00 重置）」, the pace) is the tooltip.
 */
export function ForecastLine({ forecast, id, className = "" }: { forecast: QuotaForecast; id: string; className?: string }) {
  const { t } = useI18n();
  const tone = forecastTone(forecast);
  const pace = forecast.kind === "runsOut" || forecast.kind === "lasts" ? t("quota.forecast.rate", { rate: forecast.perHour < 1 ? forecast.perHour.toFixed(1) : String(Math.round(forecast.perHour)) }) : null;
  return (
    <span data-quota-forecast={id} data-forecast-kind={forecast.kind} className={`min-w-0 truncate ${TONE[tone]} ${className}`} data-tip={[forecastText(forecast), pace].filter(Boolean).join("\n")}>
      {forecastShort(forecast)}
    </span>
  );
}

/** Segment colours of the share bar: the accent fading by rank; 其它 muted; 未归因 hatched. */
const RANK_COLOR = ["var(--accent)", "color-mix(in oklab, var(--accent) 62%, transparent)", "color-mix(in oklab, var(--accent) 36%, transparent)"];
const OTHER_COLOR = "color-mix(in oklab, var(--fg-subtle) 80%, transparent)";
const UNATTRIBUTED_BG = "repeating-linear-gradient(135deg, color-mix(in oklab, var(--fg-subtle) 55%, transparent) 0 2px, transparent 2px 4px)";

/** Whether the 谁在用 list fits beside the quota popover (components/SideList). */
export const whoFlyoutFits = sideListFits;

/**
 * 「谁在用」 under a window: a stacked share bar, the top 3 agents (约 x %, a spinner while a turn runs),
 * 其它, 未归因 above the tolerance, and the full list on demand. `attribution` undefined = loading.
 */
export function WhoUses({ attribution, onOpenAgent, hostId, folded = false }: { attribution: QuotaAttribution | null | undefined; onOpenAgent(sessionId: string): void; /** The quota's host (names resolve there). */ hostId?: string;
  /** The quota popover (owner 2026-12-18, direction A): one line of avatars and the total first; a click lists them. */
  folded?: boolean }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  // Folded, in the quota popover (owner 2026-12-18 「宽度够弹出…避免 UI 跳动」「右侧弹出，像菜单一样」): the list opens beside
  // the popover like a submenu, so the popover keeps its size and place; in place only when neither side has room.
  const side = useSideList(folded && attribution !== undefined);
  const open = side.open;
  // Names from the agent lists (lib/spendMember): an ID no list knows reads 未知成员, its ID in the tooltip.
  const resolve = useSpendMemberResolver();
  useArchivedForMembers((attribution?.rows ?? []).flatMap((r) => (r.cutexSessionId && !r.sessionDeleted ? [r.cutexSessionId] : [])), hostId);
  if (attribution === undefined && folded) {
    // One line while it is read, the summary's own height (the popover never jumps when it lands).
    return (
      <div className="flex h-6 items-center gap-1.5" data-quota-who="loading" aria-busy>
        <span className="block size-4 animate-skeleton rounded-full bg-surface-2" />
        <span className="block h-2 w-1/2 animate-skeleton rounded-full bg-surface-2" data-quota-who-placeholder="" />
      </div>
    );
  }
  if (attribution === undefined) {
    // The answer's shape while it is read (title, share bar, the top rows), so its arrival fills the place instead of
    // pushing the card down (owner 2026-11-24). A reopened card starts from the last answer (useQuotaAttribution).
    return (
      <div className="space-y-1.5" data-quota-who="loading" aria-busy>
        <span className="block text-caption/[inherit] text-subtle">{t("quota.who.title")}</span>
        <span className="block h-1 animate-skeleton rounded-full bg-surface-2" />
        <ul className="space-y-0.5" aria-hidden>
          {Array.from({ length: TOP_AGENTS }, (_, i) => (
            <li key={i} className="flex h-5 items-center py-0.5 text-xs" data-quota-who-placeholder="">
              <span className="block h-2 animate-skeleton rounded-full bg-surface-2" style={{ width: `${70 - i * 15}%` }} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const summary = attribution ? summarizeAttribution(attribution) : null;
  if (!summary) return null;
  const nameOf = (line: AttributionLine): { label: string; unknownId?: string } => {
    const id = line.row.cutexSessionId;
    if (line.row.sessionDeleted || !id) return { label: t("quota.who.deleted") };
    const name = resolve(id, line.row.agentName, hostId).name;
    return name ? { label: name } : { label: t("mention.agentUnknownMember"), unknownId: id };
  };
  const lines: { key: string; color: string; bg?: string; share: number; line?: AttributionLine; label: string; unknownId?: string }[] = [
    ...(all ? summary.all : summary.top).map((line, i) => ({ key: line.row.cutexSessionId ?? `row-${i}`, color: RANK_COLOR[i] ?? OTHER_COLOR, share: line.share, line, ...nameOf(line) })),
    ...(!all && summary.other ? [{ key: "other", color: OTHER_COLOR, share: summary.other.share, label: t("quota.who.other", { n: summary.other.count }) }] : []),
    ...(summary.unattributed !== null ? [{ key: "unattributed", color: "transparent", bg: UNATTRIBUTED_BG, share: summary.unattributed, label: t("quota.who.unattributed") }] : []),
  ];
  const note = summary.calibrated ? (summary.lowConfidence ? t("quota.who.noteLow") : t("quota.who.note")) : t("quota.who.noteShares");
  if (folded && !open) {
    const agents = (all ? summary.all : summary.top).filter((l) => l.row.cutexSessionId && !l.row.sessionDeleted);
    const count = summary.all.length;
    const first = agents[0] ? nameOf(agents[0]).label : null;
    const total = summary.top.reduce((n, l) => n + l.share, 0) + (summary.other?.share ?? 0);
    const words = first ? (count > 1 ? t("quota.who.summary", { name: first, n: count }) : t("quota.who.summaryOne", { name: first })) : summary.calibrated ? t("quota.who.title") : t("quota.who.titleShares");
    const fly = side.fly;
    return (
      <div className="relative" data-quota-who-anchor="" {...side.wrap}>
      <button type="button" data-quota-who="" data-quota-who-summary="" {...side.summary}
        data-tip={fly ? undefined : [note, ...(attribution?.coverage?.warnings ?? [])].filter(Boolean).join("\n")}
        className={`-mx-1 flex h-6 w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-lg px-1 text-xs text-subtle hover:bg-hover/50 ${fly ? "bg-hover/50" : ""}`}>
        {agents.length > 0 && (
          <span className="flex shrink-0 -space-x-1">
            {agents.slice(0, 3).map((l) => <span key={l.row.cutexSessionId} className="rounded-full ring-2 ring-[var(--float)]"><Avatar name={nameOf(l).label} seed={l.row.cutexSessionId!} size={16} /></span>)}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-left">{words}</span>
        {summary.calibrated && <span className="shrink-0 tabular-nums">{t("quota.who.share", { percent: shareText(total) })}</span>}
        <Icon name="collapsed" size="xs" className="shrink-0" />
      </button>
      {fly && (
        <MenuFlyout {...side.flyout} className="w-64" label={summary.calibrated ? t("quota.who.title") : t("quota.who.titleShares")}>
          <SideListPanel {...side.panel} data-quota-who-flyout=""
            head={<FloatHead title={summary.calibrated ? t("quota.who.title") : t("quota.who.titleShares")}
              right={<InfoMark text={[t("quota.who.approx"), note, ...(attribution?.coverage?.warnings ?? [])].filter(Boolean).join("\n")} />} />}>
            {body(true)}
          </SideListPanel>
        </MenuFlyout>
      )}
      </div>
    );
  }
  return (
    <div className="space-y-1.5" data-quota-who="" onKeyDown={folded ? side.inline.onKeyDown : undefined}>
      <div className="flex items-baseline justify-between gap-3 text-caption/[inherit] text-subtle">
        {folded
          ? <button {...side.fold} type="button" aria-expanded data-quota-who-fold="" className="flex items-center gap-0.5 hover:text-foreground">{summary.calibrated ? t("quota.who.title") : t("quota.who.titleShares")}<Icon name="expand" size="xs" className="rotate-180" /></button>
          : <span>{summary.calibrated ? t("quota.who.title") : t("quota.who.titleShares")}</span>}
        <span className="truncate" data-tip={[note, ...(attribution?.coverage?.warnings ?? [])].filter(Boolean).join("\n")}>{t("quota.who.approx")}</span>
      </div>
      {body(false)}
    </div>
  );

  function body(menu: boolean) {
    if (!summary) return null;
    return (
    <div className={menu ? "pb-0.5" : "space-y-1.5"} data-quota-who-list={menu ? "flyout" : "inline"}>
      {/* The window's used part split by who used it (shares of the recorded usage without a calibration). */}
      <div className={`flex h-1 overflow-hidden rounded-full bg-surface-2 ${menu ? "mx-2.5 mb-1.5" : "w-full"}`} aria-hidden>
        {lines.map((l) => (
          <span key={l.key} className="h-full" style={{ width: `${Math.min(100, l.share)}%`, background: l.bg ?? l.color }} />
        ))}
      </div>
      <ul role={menu ? "none" : undefined} className={menu ? "" : "space-y-0.5"}>
        {lines.map((l) => {
          const id = l.line?.row.cutexSessionId;
          const clickable = !!id && !l.line?.row.sessionDeleted;
          const tip = clickable ? [t("quota.who.open", { name: l.label }), l.unknownId && t("mention.agentIdLine", { id: l.unknownId })].filter(Boolean).join("\n") : undefined;
          const content = (
            <>
              <span className="flex size-2 shrink-0 items-center justify-center rounded-full" style={{ background: l.bg ?? l.color, ...(l.bg ? { outline: "1px solid var(--border)" } : {}) }} aria-hidden />
              <span className={`min-w-0 flex-1 truncate ${l.line ? "" : "text-muted"}`}>{l.label}</span>
              {l.line?.row.running && <Icon name="loading" size="xs" className="shrink-0 animate-spin text-subtle" label={t("quota.who.running")} />}
              <span className="shrink-0 text-subtle tabular-nums">{t("quota.who.share", { percent: shareText(l.share) })}</span>
            </>
          );
          if (menu) return (
            <li key={l.key} role="none">
              {clickable
                ? <button type="button" role="menuitem" data-quota-who-row={l.key} onClick={() => onOpenAgent(id)} data-tip={tip} className={menuRow({ hover: true })}>{content}</button>
                : <div role="menuitem" aria-disabled="true" data-quota-who-row={l.key} className={`${MENU_ROW} cursor-default`}>{content}</div>}
            </li>
          );
          return (
            <li key={l.key} className="text-xs">
              <button
                type="button"
                disabled={!clickable}
                data-quota-who-row={l.key}
                onClick={() => clickable && onOpenAgent(id)}
                data-tip={tip}
                className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-1.5 rounded px-1 py-0.5 text-left enabled:hover:bg-surface-2 disabled:cursor-default"
              >
                {content}
              </button>
            </li>
          );
        })}
      </ul>
      {summary.all.length > summary.top.length && (
        <button type="button" role={menu ? "menuitem" : undefined} data-quota-who-all="" onClick={() => setAll((v) => !v)} className={menu ? `${menuRow({ hover: true })} text-subtle` : "flex items-center gap-0.5 text-caption/[inherit] text-subtle hover:text-foreground"}>
          {all ? t("quota.who.less") : t("quota.who.all", { n: summary.all.length })}
          <Icon name="expand" size="xs" className={all ? "rotate-180" : ""} />
        </button>
      )}
    </div>
    );
  }
}
