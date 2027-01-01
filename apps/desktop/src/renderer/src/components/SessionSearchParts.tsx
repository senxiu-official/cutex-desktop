// Pieces the sidebar's 在消息记录里搜 (components/SidebarSessionSearch) and the 消息搜索 page (modules/session-search) share:
// a result's time, the searched words marked in plain text, and a filter the host's search cannot apply yet (greyed,
// with why). Helpers live in lib/sessionSearchView (Fast Refresh).
import { useI18n, type MessageKey } from "../i18n";
import { formatAbsolute, useClock } from "../lib/time";
import { rowAge } from "../lib/queueRowTime";
import { matchRuns, SENDER_FILTERS, TIME_PRESETS, type SearchFilterChoice, type SenderFilter } from "../lib/sessionSearchView";
import { SEARCH_KINDS, type SearchKind } from "../../../shared/sessionSearch";
import { Tag } from "./Tag";
import { Select } from "./settings/Form";

/** Plain text with the searched words marked (never markup from the host). */
export function Marked({ text, q }: { text: string; q: string }) {
  return <>{matchRuns(text, q).map((run, i) => (run.hit ? <mark key={i} className="rounded-sm bg-accent/15 text-current">{run.text}</mark> : run.text))}</>;
}

/** A result's time like a 接下来 row's: 「3 小时前」, the exact time in the tip. */
export function HitTime({ ms, className = "" }: { ms: number; className?: string }) {
  const { t } = useI18n();
  useClock(true);
  const age = rowAge(ms, Date.now());
  const exact = formatAbsolute(ms / 1000);
  return (
    <time data-search-hit-time="" dateTime={new Date(ms).toISOString()} data-tip={exact} className={`shrink-0 tabular-nums ${className}`}>
      {age ? t(age.key, { n: age.n }) : exact}
    </time>
  );
}

/**
 * A filter the host's search cannot apply yet: a read-only tag with what it stays at (its first choice), why in the
 * tip (docs/ui: a disabled select read as a label is a tag). `options`: the choices it would offer, for screen readers.
 */
export function GreyedFilter({ label, options, tip, data }: { label: string; options: readonly string[]; tip: string; data: string }) {
  return (
    <Tag data-search-greyed={data} data-tip={tip} role="note" aria-label={`${label}: ${options[0] ?? ""}`} aria-description={tip}>
      {options[0]}
    </Tag>
  );
}

/** 发送方: all / sent by me / sent by agents (owner 2026-11-26). Greyed: session-search-v1 has no sender filter. */
export function SenderFilterSelect() {
  const { t } = useI18n();
  return (
    <GreyedFilter
      data="sender"
      label={t("sidebar.sessionSearch.sender")}
      tip={t("sidebar.sessionSearch.senderUnavailable")}
      options={SENDER_FILTERS.map((v) => t(`sidebar.sessionSearch.sender.${v}` as MessageKey))}
    />
  );
}

/**
 * 发送方 / 类型 / 时间 as working filters (cutex session-search-v2 hosts; the others keep GreyedFilter): the shared
 * Select at toolbar size. `custom`: 时间 offers 自定义… (the page draws the two dates).
 */
export function SearchFilterSelects({ choice, onChange, custom = false }: { choice: SearchFilterChoice; onChange(next: SearchFilterChoice): void; custom?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <Select size="sm" width="w-auto max-w-44" data-search-filter="sender" active={choice.sender !== "all"} label={t("sidebar.sessionSearch.sender")} value={choice.sender} onChange={(sender) => onChange({ ...choice, sender })}
        options={SENDER_FILTERS.map((v) => ({ value: v, label: t(`sidebar.sessionSearch.sender.${v}` as MessageKey) }))} />
      <Select size="sm" width="w-auto max-w-44" data-search-filter="kind" active={choice.kind !== "all"} label={t("sidebar.sessionSearch.kind")} value={choice.kind} onChange={(kind) => onChange({ ...choice, kind })}
        options={(["all", ...SEARCH_KINDS] as const).map((v) => ({ value: v, label: t(`sidebar.sessionSearch.kind.${v}` as MessageKey) }))} />
      <Select size="sm" width="w-auto max-w-44" data-search-filter="time" active={choice.time !== "any"} label={t("sidebar.sessionSearch.time")} value={choice.time} onChange={(time) => onChange({ ...choice, time })}
        options={[...TIME_PRESETS, ...(custom ? (["custom"] as const) : [])].map((v) => ({ value: v, label: t(`sidebar.sessionSearch.time.${v}` as MessageKey) }))} />
    </>
  );
}

/** What a v2 result is, beside its agent: 委托 / 结果 (plain messages say nothing), and who sent the turn's input. */
export function HitBadges({ hit }: { hit: { kind?: SearchKind; sender?: "owner" | "agent" | "unknown" } }) {
  const { t } = useI18n();
  return (
    <>
      {hit.kind && hit.kind !== "messages" && <Tag data-search-hit-kind={hit.kind}>{t(`sidebar.sessionSearch.kind.${hit.kind}` as MessageKey)}</Tag>}
      {(hit.sender === "owner" || hit.sender === "agent") && <span data-search-hit-sender={hit.sender} className="shrink-0">{t(hit.sender === "owner" ? "sidebar.sessionSearch.sender.owner" : "sidebar.sessionSearch.sender.agents")}</span>}
    </>
  );
}
