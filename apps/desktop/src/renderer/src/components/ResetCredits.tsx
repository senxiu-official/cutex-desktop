// 额度重置券 rows (docs/design/012-reset-credits.md): the composer quota popover line, the settings 额度
// row and the exhausted-quota strip in the composer tray. Reading happens when one of them mounts (cached,
// lib/resetCredits); using one always goes through the confirm dialog (spendResetCredit).
import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { addTombstone, hasTombstone, tombstoneKey, useTombstones } from "../lib/inputLedger/nextUpTombstones";
import { NEXT_UP_PANEL_CONTROLS } from "../lib/inputLedger/nextUpRegistry";
import { useNextUpText } from "../lib/inputLedger/nextUpText";
import type { QuotaGauge } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { expiryFull, expiryText, expiresSoon, hasResetCredits, loadResetCredits, spendResetCredit, summaryText, useProfileResetCredits } from "../lib/resetCredits";
import { useClock } from "../lib/time";
import { creditsAt, lastPassedExpiry, soonestExpiry, type ResetCredit, type ResetCreditsView } from "../../../shared/resetCredits";
import { resetsIn } from "../lib/quota";
import { MENU_ROW_BOX } from "../lib/menuRow";
import { InfoMark } from "./InfoMark";
import { MenuFlyout } from "./MenuFlyout";
import { FloatHead } from "./MenuParts";
import { SideListPanel, useSideList } from "./SideList";

/** A window gauge at 0 % left (and not stale): the limit is used up. */
export function quotaExhausted(gauges: readonly QuotaGauge[] | undefined): boolean {
  return !!gauges?.some((g) => g.kind === "window" && !g.stale && g.remainingPercent !== null && g.remainingPercent !== undefined && g.remainingPercent <= 0);
}

function UseButton({ onClick, busy, compact }: { onClick(): void; busy: boolean; compact?: boolean }) {
  const { t } = useI18n();
  return (
    <button
      disabled={busy}
      onClick={onClick}
      data-testid="reset-credit-use"
      className={`shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-xs whitespace-nowrap text-foreground hover:text-accent disabled:opacity-50 ${compact ? "" : "border border-border"}`}
    >
      {busy ? t("resets.using") : t(compact ? "resets.useShort" : "resets.use")}
    </button>
  );
}

/** What the popover line says before / without a view: reading, could not read, or the provider has none. */
export function resetLineState(view: ResetCreditsView | null | undefined, error: string | null): "loading" | "error" | "unsupported" | "ready" {
  if (view === undefined) return error ? "error" : "loading";
  if (view === null || !view.supported) return "unsupported";
  return "ready";
}

/**
 * Composer quota popover: one line under the gauges, there from the moment the card opens (owner 2026-11-24: it used to
 * appear after the read and push the card). Its height never changes: 正在读取重置券… → 没有重置券 / 重置券 N 张 · 用一张
 * / 读不到重置券 / why this account has none, in place. An account already known to have none when the card opens
 * (an earlier read, cached) gets no line, as before; one found out while the card is open keeps its line (no shrink).
 *
 * With credits, the line opens their detail beside the popover like 「谁在用」 (owner 2026-12-18: 「要展开明细」「到期时间
 * 肯定要写」): one row per credit — its name (where it came from), uses left, its expiry in local time and how long is
 * left; one expiring within two days stands out. The line itself says how long the first one has left.
 */
/** Expiry points already read again for (host, profile, expiry): each listed credit passing its expiry triggers one read. */
const rereadAtExpiry = new Set<string>();

export function ResetCreditsLine({ hostId, profile, afterReset }: { hostId: string; profile: string; afterReset(): void }) {
  const { t, locale } = useI18n();
  const { view, error, using } = useProfileResetCredits(hostId, profile, true);
  const state = resetLineState(view, error);
  const ready = state === "ready" && !!view && view.supported;
  // Its own clock while a credit has an expiry (review 31faeac72: the line and detail only moved when the popover
  // re-rendered, so an expired credit still read 「还剩 15m」 and stayed the one 用一张 picks).
  const dated = ready && view.credits.some((c) => c.expiresAt !== null);
  const now = useClock(dated);
  // Count, detail, unlisted and summary all at `now` (review a014f1e87: after a failed re-read the summary still counted
  // an expired credit, and the unlisted count grew by it).
  const at = ready ? creditsAt(view, now) : null;
  const has = !!at && (at.count ?? 0) > 0;
  // The latest expiry passed so far, as last read: each reads the account's credits again, once — so a re-read that
  // failed (the old view kept) does not stop the next credit's expiry from reading again.
  const passedAt = ready ? lastPassedExpiry(view, now) : null;
  useEffect(() => {
    if (passedAt === null) return;
    const key = `${hostId}\u0000${profile}\u0000${passedAt}`;
    if (rereadAtExpiry.has(key)) return;
    rereadAtExpiry.add(key);
    void loadResetCredits(hostId, profile, true);
  }, [passedAt, hostId, profile]);
  const credits = has && at ? at.usable : [];
  const unlisted = has && at ? at.unlisted : 0;
  const listable = credits.length > 0 || unlisted > 0;
  const side = useSideList(listable);
  // Decided per host + Profile, when that pair first shows here: an open card switched to another Profile asks again
  // (review 2026-11-24: B's coupons stayed hidden after A was known to have none).
  const shownFor = `${hostId}\u0000${profile}`;
  const [known, setKnown] = useState({ shownFor, unsupported: state === "unsupported" });
  if (known.shownFor !== shownFor) setKnown({ shownFor, unsupported: state === "unsupported" });
  if (known.shownFor === shownFor ? known.unsupported : state === "unsupported") return null;
  const soonest = has && view ? soonestExpiry(view, now) : null;
  // Every listed credit has expired (until the read above answers): nothing to use.
  const canUse = has && !!view && (credits.length > 0 || !view.detailsComplete);
  const summary = state === "loading" ? t("resets.loading") : state === "error" ? t("resets.unknown") : view ? summaryText(view, t, locale, now) : t("resets.unsupported.provider");
  const text = soonest !== null ? `${summary} · ${t("resets.leftIn", { in: resetsIn(soonest, now) })}` : summary;
  const soon = soonest !== null && expiresSoon(soonest, now);
  const tip = (state === "error" ? error : view?.error) ?? text;
  // The date part gives way first in a narrow popover; how long is left always shows.
  const words = (
    <span className={`flex min-w-0 flex-1 items-baseline gap-1 ${soon ? "text-warn-text" : has ? "" : "text-subtle"}`} data-reset-credits-text="" data-tip={side.fly ? undefined : tip}>
      <span className="min-w-0 truncate">{summary}</span>
      {soonest !== null && <span className="shrink-0 whitespace-nowrap tabular-nums" data-reset-credits-left="">{`· ${t("resets.leftIn", { in: resetsIn(soonest, now) })}`}</span>}
    </span>
  );
  return (
    <div className="border-t border-border pt-2 text-xs" data-testid="reset-credits-line" data-reset-state={state} aria-busy={state === "loading" || undefined} data-reset-soon={soon ? "" : undefined}>
      <div className="relative flex h-6 items-center gap-2" data-reset-credits-anchor="" {...(listable ? side.wrap : {})}>
        <Icon name="credits" className="shrink-0 text-subtle" />
        {listable ? (
          <button type="button" data-reset-credits-summary="" {...side.summary}
            // w-0: the line takes the popover's width and does not widen it (the popover grows to its rows, w-max).
            className={`-mx-1 flex h-6 w-0 min-w-0 flex-1 items-center gap-1 rounded-lg px-1 text-left hover:bg-hover/50 ${side.fly ? "bg-hover/50" : ""}`}>
            {words}
            <Icon name="collapsed" size="xs" className="shrink-0 text-subtle" />
          </button>
        ) : words}
        {canUse && view && <UseButton compact busy={using} onClick={() => void spendResetCredit({ hostId, profile, view, t, locale, afterReset })} />}
        {listable && side.fly && (
          <MenuFlyout {...side.flyout} className="w-64" label={t("resets.title")}>
            <SideListPanel {...side.panel} data-reset-credits-flyout="" head={<FloatHead title={t("resets.title")} right={<InfoMark text={t("resets.hint")} />} />}>
              <CreditRows credits={credits} unlisted={unlisted} now={now} menu />
            </SideListPanel>
          </MenuFlyout>
        )}
      </div>
      {listable && side.open && (
        // No room beside the popover (a narrow window): the detail opens in place, with a fold button.
        <div className="mt-1 space-y-1 pb-1" data-reset-credits-inline="" onKeyDown={side.inline.onKeyDown}>
          <button {...side.fold} type="button" aria-expanded data-reset-credits-fold="" className="flex items-center gap-0.5 text-caption/[inherit] text-subtle hover:text-foreground">
            {t("resets.title")}<Icon name="expand" size="xs" className="rotate-180" />
          </button>
          <CreditRows credits={credits} unlisted={unlisted} now={now} menu={false} />
        </div>
      )}
    </div>
  );
}

/**
 * One row per usable credit, soonest expiry first: its name (title, else 重置券) and uses left; where it came from
 * (description) when cutex has it; 「12月27日 14:00 到期 · 还剩 9d 3h」 in local time (warn within two days), or 不过期.
 * When it was granted is in the tooltip. In the flyout these are figures, not actions (menu items, aria-disabled).
 */
function CreditRows({ credits, unlisted, now, menu }: { credits: ResetCredit[]; unlisted: number; now: number; menu: boolean }) {
  const { t, locale } = useI18n();
  const item = menu ? { role: "menuitem", "aria-disabled": "true" as const } : {};
  const box = menu ? `block ${MENU_ROW_BOX} cursor-default` : "block py-0.5";
  return (
    <ul role={menu ? "none" : undefined} data-reset-credits-list={menu ? "flyout" : "inline"}>
      {credits.map((c) => {
        const soon = c.expiresAt !== null && expiresSoon(c.expiresAt, now);
        const uses = c.resetsTotal && c.resetsTotal > 1
          ? t("resets.usesOf", { left: c.resetsLeft, total: c.resetsTotal })
          : c.resetsLeft > 1 ? t("resets.timesLeft", { n: c.resetsLeft }) : null;
        return (
          <li key={c.id} role={menu ? "none" : undefined}>
            <div {...item} data-reset-credit={c.id} data-reset-credit-soon={soon ? "" : undefined} className={box}
              data-tip={c.grantedAt ? t("resets.granted", { at: expiryFull(c.grantedAt, locale) }) : undefined}>
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate">{c.title ?? t("resets.creditTitle")}</span>
                {uses && <span className="shrink-0 text-caption/[inherit] text-subtle tabular-nums">{uses}</span>}
              </span>
              {c.description && <span className="block truncate text-caption/[inherit] text-subtle" data-reset-credit-source="" data-tip={c.description}>{c.description}</span>}
              <span className={`block text-caption/[inherit] tabular-nums ${soon ? "text-warn-text" : "text-subtle"}`} data-reset-credit-expiry="">
                {c.expiresAt !== null
                  ? `${t("resets.expires", { at: expiryFull(c.expiresAt, locale) })} · ${t("resets.leftIn", { in: resetsIn(c.expiresAt, now) })}`
                  : t("resets.noExpiry")}
              </span>
            </div>
          </li>
        );
      })}
      {unlisted > 0 && (
        <li role={menu ? "none" : undefined}>
          <div {...item} data-reset-credits-unlisted="" className={`${box} text-subtle`}>{t("resets.more", { n: unlisted })}</div>
        </li>
      )}
    </ul>
  );
}

/** Settings → 配置 → 额度: count, each credit's expiry, 「用一张」; unsupported accounts say why. */
export function ResetCreditsDetail({ hostId, profile, afterReset }: { hostId: string; profile: string; afterReset(): void }) {
  const { t, locale } = useI18n();
  const { view, error, using } = useProfileResetCredits(hostId, profile, true);
  if (view === undefined) return <span className="text-xs text-subtle" title={error ?? undefined}>{t(error ? "resets.unknown" : "resets.loading")}</span>;
  if (view === null) return <span className="text-xs text-subtle">{t("resets.unsupported.provider")}</span>;
  const at = creditsAt(view);
  const rows = at.usable;
  return (
    <span className="flex max-w-96 flex-col items-end gap-1 text-right" data-testid="reset-credits-detail">
      <span className="flex items-center gap-2">
        <span className={`text-sm ${view.supported && hasResetCredits(view) ? "" : "text-subtle"}`}>{summaryText(view, t, locale)}</span>
        {hasResetCredits(view) && <UseButton busy={using} onClick={() => void spendResetCredit({ hostId, profile, view, t, locale, afterReset })} />}
      </span>
      {(rows.length > 0 || at.unlisted > 0) && (
        <span className="flex flex-col items-end text-xs text-subtle">
          {rows.map((c) => (
            <span key={c.id}>
              {[c.title ?? t("resets.creditTitle"), c.resetsLeft > 1 ? t("resets.timesLeft", { n: c.resetsLeft }) : null, c.expiresAt ? t("resets.expires", { at: expiryText(c.expiresAt, locale) }) : t("resets.noExpiry")].filter(Boolean).join(" · ")}
            </span>
          ))}
          {at.unlisted > 0 && <span>{t("resets.more", { n: at.unlisted })}</span>}
        </span>
      )}
      {view.error && <span className="text-xs break-words text-danger">{view.error}</span>}
    </span>
  );
}

/** Composer tray strip when a window is used up and the account holds reset credits:
 *  「额度用完 · 有 2 张重置券 · 用一张重置券 · 收起」. 收起 (Next Up registry 1.4 §三) moves it away without using a
 *  credit; it is remembered on this computer until the number of credits changes. */
export function ResetOfferSection({ hostId, profile, afterReset }: { hostId: string; profile: string; afterReset(): void }) {
  const { t, locale } = useI18n();
  const tx = useNextUpText();
  const { view, using } = useProfileResetCredits(hostId, profile, true);
  useTombstones();
  const hideKey = tombstoneKey(hostId, profile, "resetOffer", String(view?.availableCount ?? 0));
  if (!view || !hasResetCredits(view) || hasTombstone(hideKey)) return null;
  const hide = tx(NEXT_UP_PANEL_CONTROLS.resetCredit.buttons[1]);
  const at = creditsAt(view);
  return (
    <div className="flex h-6 items-center gap-2 px-2 text-caption/[inherit] text-warn-text" data-testid="reset-offer">
      <Icon name="credits" size="xs" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t(at.pending ? "resets.offerPending" : "resets.offer", { n: at.count ?? 0 })}</span>
      <UseButton compact busy={using} onClick={() => void spendResetCredit({ hostId, profile, view, t, locale, afterReset })} />
      <button type="button" className="h-5 shrink-0 rounded px-1 text-subtle hover:bg-surface-2" data-testid="reset-offer-hide" onClick={() => addTombstone(hideKey)}>{hide}</button>
    </div>
  );
}

/** API-key profiles: only GLM / Z.ai get a line, saying their reset credits live in ZCode (nothing to use here). */
export function ResetCreditsUnsupportedRow({ hostId, profile }: { hostId: string; profile: string }) {
  const { t } = useI18n();
  const { view } = useProfileResetCredits(hostId, profile, true);
  if (view?.unsupportedReason !== "zcodeOnly") return null;
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm" data-testid="reset-credits-zcode">
      <span>{t("resets.title")}</span>
      <span className="text-right text-xs text-subtle">{t("resets.unsupported.zcodeOnly")}</span>
    </div>
  );
}
