// One service as a borderless row (owner 2026-12-06: far fewer boxes): spacing, a hover / selected tint, actions on
// hover or focus. Wide: one line — mark, name and tags, then auto-sleep paused, state, stop policy, uptime, last visit,
// memory. Narrow: the same in two lines. 📌 pins it (the cards are on the 服务 entry); right-click for the service menu.
import { memo, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../../i18n";
import { contextMenu, openMenuFrom } from "../../../lib/contextMenu";
import { isWorker } from "../../../lib/serviceWorker";
import { RemoteAccessMark } from "../RemoteAccessMark";
import { blockedReason, isWaste, purposeOf } from "../overview";
import { kindWords } from "../lifecycle";
import { purposeWords } from "./words";
import type { OverviewApi, Row } from "./api";
import { BlockedNote, HostChip, KindTag, LastVisit, PolicyCell, PurposeTag, StateWord, StatusMark, UsageCell } from "./parts";
import { SUBGRID } from "./grid";
import { ReasonButton } from "../../../components/ReasonButton";
import { btn } from "../../../components/Button";
import { Tag } from "../../../components/Tag";
import { serviceBlock } from "./reasons";
import { uptimeWords } from "./words";

type RowProps = { row: Row; ov: OverviewApi; actions?: ReactNode; usageColumn?: boolean; extra?: ReactNode; /** rowSig: what may change on a tick. */ sig?: string };

/**
 * A row that re-renders only when its service or its signature (rowSig) changed — a clock tick that changes no label
 * leaves it alone. Rows with their own actions / extras (待处理) always render.
 */
export const MemoServiceRow = memo(ServiceRow, (a: RowProps, b: RowProps) =>
  a.sig !== undefined && a.sig === b.sig && a.row.item === b.row.item && a.row.key === b.row.key && a.usageColumn === b.usageColumn && a.ov === b.ov && !a.actions && !b.actions && !a.extra && !b.extra);

export function ServiceRow({ row, ov, actions, usageColumn = false, extra }: RowProps) {
  const { t } = useI18n();
  const s = row.item;
  const stale = ov.stale(row);
  const selected = ov.selected.has(row.key);
  const pinned = ov.pinned.has(row.key);
  const waste = isWaste(s, ov.now, ov.idleOn(row.hostId));
  const purpose = purposeOf(s);
  const badge = ov.badgeOf(row);
  // Only when the listed rows come from more than one host (ov.marks), after the name: it gives way first.
  const host = ov.marks ? ov.hostLook(row.hostId) : undefined;
  const hostChip = host && <HostChip host={host} />;
  const up = uptimeWords(t, s, ov.now);
  const restarts = s.process?.restarts ? t("services.ov.restarts", { n: s.process.restarts }) : null;
  // An unknown pause code wraps to its own line on a wide row (it is never cut).
  const blocked = blockedReason(s);
  const name = (
    // Not openable (host not connected / archived): says why on hover and focus, and a press does nothing (P1-12 r1).
    <ReasonButton data-service-name="" reason={serviceBlock(t, stale, s.archived)} onClick={() => ov.open(row)}
      // The tags may be dropped for room: the name's tooltip carries them.
      title={[s.displayName || s.slug, s.runtime !== "managed" && (s.runtime === "external" ? t("services.ov.kindTag.external") : kindWords(t, s)), purpose && purposeWords(t, purpose), badge, isWorker(s) ? t("services.worker.nameHint") : s.url].filter(Boolean).join("\n")}
      className="min-w-0 max-w-full shrink truncate rounded-sm text-left text-sm font-medium hover:underline aria-disabled:cursor-default aria-disabled:text-subtle aria-disabled:no-underline">
      {s.displayName || s.slug}
    </ReasonButton>
  );
  const tags = (
    // Tags give way before the name (it does not shrink; they take what is left), and a tag that does not fit is dropped
    // whole, never cut: they wrap onto a hidden second line. The empty first item keeps even the first tag off line one
    // unless it fits.
    <span data-service-tags="" className="flex h-[18px] min-w-0 shrink-[100] flex-wrap items-center gap-x-1.5 overflow-hidden">
      <span aria-hidden className="h-[18px] w-0" />
      {s.starred && <span className="inline-flex shrink-0 text-warn-text"><Icon name="star" size="xs" /></span>}
      {pinned && <span data-service-pinned="" title={t("services.ov.pinned")} className="inline-flex shrink-0 text-subtle"><Icon name="pin" size="xs" /></span>}
      <RemoteAccessMark on={s.remoteAccess} />
      <KindTag s={s} />
      {badge && <Tag tone="accent" className="max-w-28 truncate" data-tip={badge}>{badge}</Tag>}
      {purpose && <PurposeTag purpose={purpose} ov={ov} />}
    </span>
  );
  // The state, then what qualifies it: 「运行中 · 重启 2 次」, the auto-sleep-paused mark with its (i). Its timing follows
  // the stop policy (PolicyCell). Wraps to a second line rather than cut.
  const state = (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-caption">
      <StateWord s={s} className="text-caption" />
      {restarts && <><span aria-hidden className="text-subtle">·</span><span data-service-restarts="" className="whitespace-nowrap text-warn-text">{restarts}</span></>}
      {blocked === "usage_ledger_unreadable" && <BlockedNote s={s} compact />}
    </span>
  );
  const check = (
    <input type="checkbox" checked={selected} disabled={stale} onChange={() => ov.toggleSelected(row.key)} aria-label={t("services.ov.select", { name: s.displayName || s.slug })}
      className={`size-3.5 shrink-0 accent-[var(--accent)] ${selected || ov.selected.size ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`} />
  );
  const hoverActions = (
    <span className={`flex shrink-0 items-center gap-0.5 ${actions ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
      {actions}
      {!s.archived && <ReasonButton data-service-pin-toggle={pinned ? "on" : "off"} reason={pinned ? null : serviceBlock(t, stale)} aria-label={t(pinned ? "services.ov.unpin" : "services.ov.pin")} title={t(pinned ? "services.ov.unpin" : "services.ov.pin")}
        onClick={() => (pinned ? ov.unpin(row.key) : ov.pin(row))} className={`${btn({ variant: "ghost", size: "sm", icon: true })}`}><Icon name={pinned ? "unpin" : "pin"} size="xs" /></ReasonButton>}
      <ReasonButton data-service-row-more="" reason={serviceBlock(t, stale)} aria-label={t("services.more")} onClick={(e) => openMenuFrom(e.currentTarget, ov.menu(row))} className={`${btn({ variant: "ghost", size: "sm", icon: true })}`}><Icon name="more" size="xs" /></ReasonButton>
    </span>
  );
  const logs = ov.logs(row);
  return (
    <li data-service-row={row.key} data-selected={selected || undefined} data-waste={waste || undefined}
      onContextMenu={(e) => { if (!stale) contextMenu(() => ov.menu(row))(e); }}
      className={`group rounded-md px-2 ${ov.narrow ? "py-1.5" : `py-1 ${SUBGRID}`} ${selected ? "bg-selected" : "hover:bg-hover"} ${stale ? "opacity-60" : ""}`}>
      {ov.narrow ? (
        <>
          <span className="flex min-w-0 items-center gap-1.5">{check}<StatusMark s={s} />{name}{hostChip}{tags}<span className="ml-auto" />{state}{hoverActions}</span>
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-9">
            <PolicyCell row={row} ov={ov} timing={false} /><BlockedNote s={s} />
            <LastVisit s={s} now={ov.now} warn={waste} />
            {up && <span className="text-caption text-subtle">{up}</span>}
            {restarts && <span className="text-caption text-warn-text">{restarts}</span>}
            <UsageCell s={s} now={ov.now} />{extra}
          </span>
        </>
      ) : (
        <span data-service-grid="" className={`${SUBGRID} items-center`}>
          <span className="flex items-center gap-2">{check}<StatusMark s={s} /></span>
          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            {name}{hostChip}{tags}{extra}
          </span>
          <span data-service-col="state" className="min-w-0">{state}</span>
          <span data-service-col="policy" className="flex min-w-0 overflow-hidden"><PolicyCell row={row} ov={ov} /></span>
          {!ov.dense && <span data-service-col="uptime" className="truncate text-right text-caption text-subtle">{up ?? ""}</span>}
          <span data-service-col="visit" className="flex min-w-0 justify-end overflow-hidden"><LastVisit s={s} now={ov.now} warn={waste} /></span>
          {usageColumn && <span data-service-col="usage" className="flex min-w-0 justify-end overflow-hidden"><UsageCell s={s} now={ov.now} /></span>}
          <span className="flex justify-end">{hoverActions}</span>
        </span>
      )}
      {!ov.narrow && blocked && blocked !== "usage_ledger_unreadable" && <div className="col-span-full pb-0.5 pl-9"><BlockedNote s={s} /></div>}
      {logs && <div data-service-row-logs="" className="col-span-full mt-1.5 mb-1 pl-6">{logs}</div>}
    </li>
  );
}
