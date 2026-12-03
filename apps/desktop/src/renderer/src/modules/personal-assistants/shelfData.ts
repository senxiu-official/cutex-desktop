// what the 今日 Shelf reads — today's agenda as one timeline (提醒, calendar
// events, 定期任务 runs), the latest brief, and asking the assistant in its conversation. Hooks and helpers only.
import { useEffect, useState } from "react";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { hostApi, openHostAgent } from "../../lib/hostLists";
import { localTimeZone } from "../../lib/dateText";
import { useApp } from "../../store";
import { useI18n } from "../../i18n";
import { phase1 } from "./phase1Api";
import type { PaBriefView } from "./phase1Contract";
import { paErrorText, usePaTick, type PaHost } from "./paHooks";

export interface TimelineItem {
  key: string;
  at: number;
  /** End of a calendar event (ms), else null. */
  until: number | null;
  kind: "reminder" | "event" | "schedule";
  text: string;
}

export const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const ms = (iso: string | null | undefined) => {
  const v = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(v) ? v : null;
};

/** Today's agenda as one list by time (null while reading; `error` when the last read failed). */
export function useTodayTimeline(hostId: string, host: PaHost | undefined, assistant: PaAssistant): { items: TimelineItem[] | null; error: string | null; reload(): void } {
  const { t } = useI18n();
  const [items, setItems] = useState<TimelineItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = !!host?.online;
  const tick = usePaTick(hostId, assistant.id, "requests", "calendar", "assistant", "agenda");
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!online || !assistant.sessionId) return;
    let live = true;
    const zone = host?.features.readiness ? localTimeZone() : undefined;
    hostApi(hostId).paAgenda(assistant.id, { limit: 50, ...(zone ? { displayTimezone: zone } : {}) }).then(
      (a) => {
        if (!live) return;
        const out: TimelineItem[] = [];
        for (const r of a.reminders) { const at = ms(r.at); if (at != null) out.push({ key: `r:${r.alarmId}`, at, until: null, kind: "reminder", text: r.message }); }
        for (const e of a.calendar?.items ?? []) { const at = ms(e.startsAt); if (at != null) out.push({ key: `e:${e.id}`, at, until: ms(e.endsAt), kind: "event", text: e.title }); }
        for (const s of a.schedules) { const at = ms(s.nextRunAt ?? null); if (at != null) out.push({ key: `s:${s.id ?? s.scheduleId}`, at, until: null, kind: "schedule", text: String(s.name ?? s.title ?? "") }); }
        setItems(out.sort((x, y) => x.at - y.at));
        setError(null);
      },
      (e: unknown) => live && setError(paErrorText(e, t)),
    );
    return () => { live = false; };
  }, [hostId, assistant.id, assistant.sessionId, online, tick, nonce]); // eslint-disable-line react-hooks/exhaustive-deps -- `t` only words the error
  return { items, error, reload: () => setNonce((n) => n + 1) };
}

/** The latest brief (undefined while reading, null: the host has no brief). */
export function useBrief(hostId: string, host: PaHost | undefined, assistant: PaAssistant): { brief: PaBriefView | null | undefined; error: string | null } {
  const { t } = useI18n();
  const [brief, setBrief] = useState<PaBriefView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const online = !!host?.online;
  const tick = usePaTick(hostId, assistant.id, "brief");
  useEffect(() => {
    if (!online) return;
    let live = true;
    phase1.brief(hostId, host?.featureSet, assistant.id).then((b) => live && (setBrief(b), setError(null)), (e: unknown) => live && setError(paErrorText(e, t)));
    return () => { live = false; };
  }, [hostId, assistant.id, online, host?.featureSet, tick]); // eslint-disable-line react-hooks/exhaustive-deps -- `t` only words the error
  return { brief, error };
}

/** Puts `text` into the assistant's input box (its conversation opens when it is not on screen); the owner sends it. */
export function askAssistant(hostId: string, assistant: PaAssistant, text: string): void {
  const sessionId = assistant.sessionId;
  if (!sessionId) return;
  useApp.getState().insertIntoComposer(sessionId, text, "append", undefined, hostId);
  void openHostAgent(hostId, sessionId);
}
