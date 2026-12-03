// A 定期任务's time rule while it is edited (the coordination template form and the own-schedule form): 每天 / 每周
// at a host-local HH:MM, or every n hours (1 … 366 days). `rule` = the valid rule, or null while it is not one.
import { useState } from "react";
import type { PaRule } from "../../../../shared/personalAssistants";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface RuleDraft {
  kind: PaRule["kind"];
  setKind(k: PaRule["kind"]): void;
  time: string;
  setTime(v: string): void;
  weekday: string;
  setWeekday(v: string): void;
  hours: string;
  setHours(v: string): void;
  rule: PaRule | null;
}

export function useRuleDraft(start: PaRule): RuleDraft {
  const [kind, setKind] = useState<PaRule["kind"]>(start.kind);
  const [time, setTime] = useState(start.kind === "interval" ? "09:00" : start.time);
  const [weekday, setWeekday] = useState(String(start.kind === "weekly" ? start.weekday : 1));
  const [hours, setHours] = useState(String(start.kind === "interval" ? start.hours : 24));
  const hoursN = Number(hours);
  const rule: PaRule | null =
    kind === "interval" ? (Number.isInteger(hoursN) && hoursN >= 1 && hoursN <= 24 * 366 ? { kind, hours: hoursN } : null)
    : !TIME.test(time) ? null
    : kind === "weekly" ? { kind, weekday: Number(weekday), time } : { kind, time };
  return { kind, setKind, time, setTime, weekday, setWeekday, hours, setHours, rule };
}
