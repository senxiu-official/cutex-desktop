import type { DesktopApi } from "../../../../shared/ipc";
import type { PaAssistant, PaReminder } from "../../../../shared/personalAssistants";
import type { PaBriefView } from "../../../../shared/personalAssistantsPhase1";
import { MODE, READINESS, HOST_ZONE, Refusal } from "./mock.config";
import { todayAt, seats, type PaContext } from "./mock.state";

export function mockAgenda({ state, core, delay, find, changed, once }: PaContext): Pick<DesktopApi,
  "paBrief" | "paBriefSchedule" | "paReminderCreate" | "paAgenda"
> {
  const briefs = new Map<string, PaBriefView>();
  const briefOf = (a: PaAssistant): PaBriefView => {
    let b = briefs.get(a.id);
    if (!b) {
      const first = a.id === state.assistants[0]?.id;
      b = first
        ? { revision: 1, times: ["08:30", "17:30"], timezone: null, latest: { at: todayAt(8, 30), text: "早上好。今天有 2 件等你确认：Waveline 推送排查要不要交给主管、cutex-desktop 的发布说明。\n在办 3 件，其中设置页拆分已被主管接手。17:00 提醒你确认本周发布说明。", sources: ["requests", "reminders", "calendar"] }, pending: null, stale: false }
        : { revision: 0, times: [], timezone: null, latest: null, pending: null, stale: false };
      // `?pa=briefWriting`: the 17:30 run is being written, done a few seconds later (announced as `brief`);
      // `?pa=briefStale`: the 12:00 run was replaced by 17:30 unwritten (the 08:30 brief stays).
      if (first && MODE === "briefWriting") {
        b.pending = { runId: "brief-run-1730", scheduledAt: todayAt(17, 30), queued: true };
        setTimeout(() => {
          const cur = briefs.get(a.id);
          if (!cur?.pending) return;
          briefs.set(a.id, { ...cur, revision: cur.revision + 1, pending: null, stale: false, latest: { at: new Date().toISOString(), text: "下午好。等你确认的都处理完了；Waveline 推送排查已交给主管。明早 08:30 再写一份。", sources: ["requests", "reminders"] } });
          changed(a.id, "brief");
        }, 8000);
      }
      if (first && MODE === "briefStale") b.stale = true;
      briefs.set(a.id, b);
    }
    return structuredClone(b);
  };
  const added = new Map<string, PaReminder[]>();
  const today = (iso: string | null | undefined) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
  /** `?pa=agendaFail`: agenda reads so far per assistant (the first one succeeds). */
  const agendaReads = new Map<string, number>();
  return {
    async paBrief(id: string) {
      await delay();
      return briefOf(find(id));
    },
    async paBriefSchedule(id: string, body: { actionId: string; expectedRevision: number; times: string[]; timezone: string | null }) {
      await delay();
      return structuredClone(once(body.actionId, [id, body.expectedRevision, body.times, body.timezone], () => {
        const a = find(id);
        const b = briefOf(a);
        if (b.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
        // A schedule reset clears `stale` (cutex r299).
        const next = { ...b, revision: b.revision + 1, times: [...new Set(body.times)].sort(), timezone: body.timezone, stale: false };
        briefs.set(id, next);
        changed(id, "brief");
        return next;
      }));
    },
    async paReminderCreate(id: string, body: { actionId: string; at: string; message: string }) {
      await delay();
      return structuredClone(once(body.actionId, [id, body.at, body.message], () => {
        find(id);
        const r: PaReminder = { alarmId: `al-${body.actionId.slice(-8)}`, at: body.at, message: body.message, state: "pending" };
        added.set(id, [...(added.get(id) ?? []), r]);
        changed(id, "assistant");
        return r;
      }));
    },
    async paAgenda(id, q = {}) {
      await delay();
      const a = find(id);
      const reads = (agendaReads.get(id) ?? 0) + 1;
      agendaReads.set(id, reads);
      if (MODE === "agendaFail" && reads > 1) throw new Refusal("host_unreachable", "The host did not answer.");
      const now = new Date().toISOString();
      const src = (status: string, reason: string | null = null, observedAt: string | null = now, timezone: string | null = HOST_ZONE) => ({ instanceId: state.instance, timezone, observedAt, status, reason });
      const zones = READINESS ? {
        displayTimezone: q.displayTimezone ?? HOST_ZONE, hostTimezone: HOST_ZONE, observedAt: now,
        sources: {
          requests: src("ready"), reminders: src("ready"), schedules: src("ready"), dueRequests: src("ready"),
          projects: a.id === state.assistants[0]?.id ? src("ready") : src("unknown", "directory_unavailable", null),
          calendar: (state.calendars.get(id)?.source ? src("snapshot", "imported_snapshot", state.calendars.get(id)!.observedAt, "UTC") : src("disconnected", "calendar_disconnected", null, "UTC")),
        },
      } : {};
      const items = state.requests.filter((r) => r.assistantId === id && a.config.projectIds.includes(r.projectId) && !["completed", "declined", "cancelled"].includes(r.state));
      const own = a.id === state.assistants[0]?.id;
      const seat = seats(core);
      const cal = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      const r296 = MODE !== "r295";
      return {
        date: q.date ?? new Date().toISOString().slice(0, 10), timezone: READINESS ? (q.displayTimezone ?? HOST_ZONE) : "host", ...zones, items: structuredClone(items), nextCursor: null,
        reminders: [
          ...(own ? [
            { alarmId: "al-1", at: todayAt(9, 30), message: "看一下 Waveline 推送排查的进展", state: "delivered" },
            { alarmId: "al-2", at: todayAt(17, 0), message: "提醒你确认本周发布说明", state: "pending" },
          ] : []),
          ...structuredClone(added.get(id) ?? []),
        ].sort((x, y) => x.at.localeCompare(y.at)),
        nextReminderCursor: null,
        schedules: own ? [{ id: "sch-1", name: "每日议程整理", nextRunAt: todayAt(21, 0) }] : [],
        nextScheduleCursor: null,
        projects: r296 ? a.config.projectIds.map((projectId) => (seat[projectId] ? { projectRef: { instanceId: state.instance, projectId }, director: seat[projectId]!, lifecycle: "active", issue: null } : { projectRef: { instanceId: state.instance, projectId }, director: null, lifecycle: null, issue: "project_not_found" })) : null,
        nextProjectCursor: null,
        dueRequests: r296 ? structuredClone(state.requests.filter((r) => r.assistantId === id && today(r.dueAt))) : null,
        nextDueCursor: null,
        calendar: r296 ? { revision: cal.revision, status: cal.source ? "ready" : "disconnected", source: cal.source, observedAt: cal.observedAt, items: structuredClone(cal.events.filter((e) => today(e.startsAt) || (new Date(e.startsAt) < new Date() && new Date(e.endsAt) > new Date()))), nextCursor: null } : null,
      };
    },
  };
}
