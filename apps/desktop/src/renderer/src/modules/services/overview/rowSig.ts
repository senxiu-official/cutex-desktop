// What a management row shows that can change without its service changing (owner 2026-12-06, performance): the clock's
// labels at their coarse steps (minutes under an hour, then hours, days), selection, pins, filters, width. A row whose
// signature and service are unchanged skips the 30 s tick (ServiceRow memo); handlers reach the page's latest state
// through a stable OverviewApi (ServicesPage).
import type { useI18n } from "../../../i18n";
import { relativeAt } from "../serviceTime";
import { isWaste, processUsage } from "../overview";
import type { OverviewApi, Row } from "./api";
import { uptimeWords } from "./words";

type T = ReturnType<typeof useI18n>["t"];

export function rowSig(row: Row, ov: OverviewApi, t: T, locale: string): string {
  const s = row.item;
  const when = ov.timing(row);
  return [
    ov.selected.has(row.key), ov.selected.size > 0, ov.pinned.has(row.key), ov.narrow, ov.dense, ov.marks, ov.hostLook(row.hostId)?.label,
    ov.stale(row), ov.purpose, !!ov.logs(row), ov.policyEditable(row), ov.organizable(row), ov.badgeOf(row), ov.idleOn(row.hostId),
    when?.text, when?.title, uptimeWords(t, s, ov.now), s.lastTrafficAt ? relativeAt(s.lastTrafficAt, ov.now, locale) : "",
    isWaste(s, ov.now, ov.idleOn(row.hostId)), processUsage(s, ov.now)?.stale,
  ].join("\u0001");
}
