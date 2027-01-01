// The composer quota popover's body (owner 2026-12-18 picked direction A 「安静列表」, .claude/previews/quota-panel-visual;
// popover style: docs/ui popover-style). One quiet list: per window its name and figure, the bar (the even-pace triangle
// and the window ticks stay, owner 2026-12-12: 「别把刻度线又删掉了」), then 「重置 · 结论」 in small grey. Windows merged
// into one ring of the input bar share one reset line. 谁在用 is one line of avatars under the 5h window; 重置券 keeps a
// place of its own (「额度券给我留出来」), 没有重置券 included. Display settings (圈 / 倒计时 per window, merging, the
// run-out notice, 剩余 / 已用) live behind 设置 (「设置早就该隐藏了」), not on the popover's face.
import { useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { composerGauges, formatBalance, gaugeChoiceName, observedClock, quotaFill, quotaPercent, quotaTextKey, remainingColor, resetsIn, usedRatio, type GaugeChoice, type QuotaGauge, type QuotaView } from "../lib/quota";
import { quotaBarColor, type QuotaForecast } from "../lib/quotaForecast";
import { GaugeBar } from "./GaugeBar";
import { ForecastLine } from "./QuotaInsight";
import { ProfileAvatar, type AvatarProfile } from "./ProfileAvatar";
import { Ring } from "./Ring";

export interface QuotaPanelProps {
  profile: string | null;
  item?: AvatarProfile;
  hostId: string;
  gauges: QuotaGauge[];
  observed: number | null;
  view: QuotaView;
  merge: boolean;
  runOutAlert: boolean;
  resetDefault: boolean;
  choices: Readonly<Record<string, GaugeChoice>>;
  title(g: QuotaGauge): string;
  forecastOf(g: QuotaGauge): QuotaForecast | null;
  refreshing: boolean;
  onRefresh?(): void;
  /** 谁在用 of a window, or null (rendered under the 5h window). */
  who(g: QuotaGauge): ReactNode;
  /** Above the list (the Profile switch). */
  top?: ReactNode;
  /** Below the list: why a Claude Profile has no fresh reading. */
  hint?: ReactNode;
  /** 重置券 (its own place, when the host reads them). */
  credits?: ReactNode;
  setView(v: QuotaView): void;
  setMerge(v: boolean): void;
  setRunOutAlert(v: boolean): void;
  toggle(g: QuotaGauge, field: "ring" | "reset"): void;
  /** The other two quota places (feature inventory 2026-12-18, G): this account's page, every account's on 用量. */
  openAccount?(): void;
  openAll?(): void;
}

export function QuotaPanelBody(p: QuotaPanelProps) {
  const [page, setPage] = useState<"quota" | "settings">("quota");
  return (
    <div className="max-w-[min(calc(28rem-0.5rem),calc(100vw-40px))] min-w-[min(344px,calc(100vw-40px))] space-y-2.5 px-3 py-2.5" data-quota-panel={page}>
      {p.top}
      {page === "settings" ? <QuotaSettings {...p} back={() => setPage("quota")} /> : <QuotaList {...p} openSettings={() => setPage("settings")} />}
    </div>
  );
}

const DANGER = "var(--danger)";

function QuotaList(p: QuotaPanelProps & { openSettings(): void }) {
  const { t } = useI18n();
  // Same-reset windows as the input bar groups them (every window, shown or not), when merging is on.
  const groups = composerGauges(p.gauges, {}, p.resetDefault, p.merge).map((r) => r.members);
  const grouped = new Set(groups.flat().map((g) => g.id));
  const order: QuotaGauge[][] = [];
  const placed = new Set<string>();
  for (const g of p.gauges) {
    if (placed.has(g.id)) continue;
    const group = grouped.has(g.id) ? groups.find((m) => m.some((x) => x.id === g.id))! : [g];
    group.forEach((x) => placed.add(x.id));
    order.push(group);
  }
  const row = (g: QuotaGauge, withReset: boolean) => <QuotaRow key={g.id} g={g} p={p} withReset={withReset} />;
  return (
    <>
      <div className="-mx-1 flex items-center gap-1.5">
        {p.profile ? (
          // Whose quota this is (owner 2026-12-16): the account as the title; switching is the section above.
          <span className="flex min-w-0 items-center gap-1.5 px-1" data-quota-source="" data-tip={t("composer.quota.sourceTip", { name: p.profile })}>
            {p.item && <ProfileAvatar profile={p.item} size={16} host={p.hostId} />}
            <span className="truncate text-ui font-semibold">{p.profile}</span>
          </span>
        ) : <span className="px-1 text-meta text-subtle">{t("composer.quota.title")}</span>}
        <span className="ml-auto" />
        {p.onRefresh && (
          <button type="button" onClick={p.onRefresh} aria-busy={p.refreshing || undefined} data-pending={p.refreshing ? "" : undefined} aria-label={t("composer.quota.refresh")}
            data-tip={p.observed !== null ? t("composer.quota.refreshAt", { at: observedClock(p.observed) }) : t("composer.quota.refresh")}
            className="press-icon flex shrink-0 items-center gap-1 rounded-lg px-1 py-0.5 text-caption/[inherit] text-subtle tabular-nums hover:bg-hover/50 hover:text-foreground">
            <Icon name="refresh" size="xs" className={p.refreshing ? "animate-spin" : undefined} />
            {p.observed !== null && <span data-quota-observed="">{observedClock(p.observed)}</span>}
          </button>
        )}
        <button type="button" data-quota-settings-open="" onClick={p.openSettings} className="shrink-0 rounded-lg px-1 py-0.5 text-meta text-subtle hover:bg-hover/50 hover:text-foreground">
          {t("composer.quota.settings")}
        </button>
      </div>
      {p.gauges.length === 0 && <p className="text-xs text-subtle">{t("composer.quota.none")}</p>}
      {p.gauges.length > 0 && (
        <div className="space-y-3" data-quota-rows="">
          {order.map((group) => group.length === 1 ? row(group[0]!, true) : (
            <div key={group[0]!.id} data-quota-merged={group.map((g) => g.id).join(" ")}>
              <div className="mb-1 flex items-center gap-1.5 text-caption/[inherit] text-subtle" data-quota-merged-caption="">
                <Ring ratio={0} size={12} view={p.view} segments={group.flatMap((m) => { const r = quotaFill(m, p.view); return r === null ? [] : [{ id: m.id, ratio: r, label: p.title(m), color: quotaBarColor(r, p.view, p.forecastOf(m)) }]; })} />
                <span className="tabular-nums">{group[0]!.resetAt ? t("composer.quota.mergedResets", { in: resetsIn(Math.min(...group.map((m) => m.resetAt ?? Infinity))) }) : ""}</span>
              </div>
              <div className="space-y-3">{group.map((g) => row(g, false))}</div>
            </div>
          ))}
        </div>
      )}
      {p.hint}
      {p.credits}
    </>
  );
}

function QuotaRow({ g, p, withReset }: { g: QuotaGauge; p: QuotaPanelProps; withReset: boolean }) {
  const { t } = useI18n();
  const fill = quotaFill(g, p.view);
  const percent = quotaPercent(g, p.view);
  const forecast = p.forecastOf(g);
  // Red only when it is about to run out (the bar's own rule); a warning is the forecast's words.
  const left = usedRatio(g) === null ? null : 1 - usedRatio(g)!;
  const danger = g.kind === "window" && left !== null && remainingColor(left) === DANGER;
  const who = p.who(g);
  return (
    <div className={g.stale ? "opacity-60" : undefined} data-quota-row={g.id} data-tip={g.observedAt ? t("composer.quota.observedAt", { at: observedClock(g.observedAt) }) : undefined}>
      <div className="flex items-baseline gap-2">
        <span data-quota-label={g.id} data-tip={p.title(g)} className="line-clamp-2 min-w-0 flex-1 text-ui break-words">
          {p.title(g)}
          {g.stale && <span className="ml-1 text-xs text-warn-text" data-tip={t("composer.quota.stale")}>~</span>}
        </span>
        {g.kind === "balance"
          ? <span className="shrink-0 text-ui font-medium whitespace-nowrap tabular-nums" data-tip={g.balance ?? undefined}>{formatBalance(g.balance)}</span>
          : <span className={`shrink-0 text-ui font-medium whitespace-nowrap tabular-nums ${danger ? "text-danger-text" : ""}`} data-quota-percent="">{percent === null ? "—" : t(quotaTextKey(p.view), { percent })}</span>}
      </div>
      {/* The bar's colour is the forecast line's (owner 2026-12-21): accent, warn when it runs out early, danger near the end. */}
      {fill !== null && <GaugeBar ratio={fill} view={p.view} gauge={g} color={quotaBarColor(fill, p.view, forecast)} quiet className="mt-1.5 h-1 w-full" />}
      {((withReset && g.resetAt) || forecast) && (
        <div className={`flex items-center gap-2 text-xs ${fill !== null ? "mt-2" : "mt-0.5"}`}>
          {withReset && g.resetAt && <span className="shrink-0 text-subtle tabular-nums" data-quota-resets="">{t("composer.quota.resets", { in: resetsIn(g.resetAt) })}</span>}
          {forecast && <ForecastLine forecast={forecast} id={g.id} className="ml-auto text-right" />}
        </div>
      )}
      {g.error && <p className="mt-0.5 text-xs text-danger-text [overflow-wrap:anywhere]" data-quota-error="">{g.error}</p>}
      {who && <div className="mt-1">{who}</div>}
    </div>
  );
}

/** ⌘K-style pill (≤ 3 choices or a per-row on / off): the chosen one is the foreground colour. */
function Pill({ on, onClick, children, ...rest }: { on: boolean; onClick(): void; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} {...rest}
      className={`rounded-full border px-[9px] py-0.5 text-meta whitespace-nowrap ${on ? "border-foreground bg-foreground text-background" : "border-border text-muted hover:bg-hover/50"}`}>
      {children}
    </button>
  );
}

/** Small switch (16 × 28): off is surface-2 with a hairline, never a big white knob. */
function SmallSwitch({ on, set, label, ...rest }: { on: boolean; set(v: boolean): void; label: string } & Record<`data-${string}`, string | undefined>) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} {...rest}
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-surface-2 ring-1 ring-border ring-inset"}`}>
      <span className={`absolute top-0.5 size-3 rounded-full transition-all ${on ? "left-3.5 bg-on-accent" : "left-0.5 bg-subtle"}`} />
    </button>
  );
}

/** 设置 › 额度显示: what used to sit on the popover's face (the eye / clock per window, the switches, 剩余 / 已用). */
function QuotaSettings(p: QuotaPanelProps & { back(): void }) {
  const { t } = useI18n();
  const windows = p.gauges.filter((g) => g.kind !== "balance");
  const choice = (g: QuotaGauge) => p.choices[gaugeChoiceName(g)];
  return (
    <div className="space-y-2.5" data-quota-settings="">
      <div className="-mx-1 flex items-center gap-1">
        <button type="button" data-quota-settings-back="" aria-label={t("composer.quota.back")} data-tip={t("composer.quota.back")} onClick={p.back}
          className="press-icon flex size-6 items-center justify-center rounded-lg text-subtle hover:bg-hover/50 hover:text-foreground">
          <Icon name="returnBack" size="xs" />
        </button>
        <span className="text-meta font-medium text-subtle">{t("composer.quota.settingsTitle")}</span>
      </div>
      <div className="flex items-center justify-between gap-2 text-ui">
        <span>{t("composer.quota.view")}</span>
        <span className="flex gap-1" role="group" aria-label={t("composer.quota.view")}>
          <Pill on={p.view === "remaining"} onClick={() => p.setView("remaining")} data-quota-view="remaining">{t("composer.quota.view.remaining")}</Pill>
          <Pill on={p.view === "used"} onClick={() => p.setView("used")} data-quota-view="used">{t("composer.quota.view.used")}</Pill>
        </span>
      </div>
      {windows.length > 0 && (
        <div className="space-y-1">
          <div className="text-meta font-medium text-subtle">{t("composer.quota.composerRow")}</div>
          {windows.map((g) => {
            const ring = choice(g)?.ring !== false;
            const reset = choice(g)?.reset ?? p.resetDefault;
            return (
              <div key={g.id} className="flex items-center gap-1.5">
                <span className={`min-w-0 flex-1 truncate text-ui ${ring ? "" : "text-muted"}`} data-tip={p.title(g)}>{p.title(g)}</span>
                <Pill on={ring} onClick={() => p.toggle(g, "ring")} data-quota-ring-toggle={g.id}>{t("composer.quota.ringShort")}</Pill>
                <Pill on={reset} onClick={() => p.toggle(g, "reset")} data-quota-reset-toggle={g.id}>{t("composer.quota.resetShort")}</Pill>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 text-ui">
        <span>{t("composer.quota.merge")}</span>
        <SmallSwitch on={p.merge} set={p.setMerge} label={t("composer.quota.merge")} data-quota-merge-toggle="" />
      </div>
      <div className="flex items-center justify-between gap-3 text-ui" data-tip={t("quota.alert.settingHint")}>
        <span>{t("quota.alert.setting")}</span>
        <SmallSwitch on={p.runOutAlert} set={p.setRunOutAlert} label={t("quota.alert.setting")} data-quota-alert-toggle="" />
      </div>
      {(p.openAccount || p.openAll) && (
        <div className="flex flex-wrap gap-x-3 border-t border-border pt-2 text-meta" data-quota-links="">
          {p.openAccount && <button type="button" data-quota-link="account" onClick={p.openAccount} className="text-subtle hover:text-foreground hover:underline">{t("quota.link.account")}</button>}
          {p.openAll && <button type="button" data-quota-link="all" onClick={p.openAll} className="text-subtle hover:text-foreground hover:underline">{t("quota.link.all")}</button>}
        </div>
      )}
    </div>
  );
}
