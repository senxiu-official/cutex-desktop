import type { DesktopApi } from "../../../../shared/ipc";
import type { PaTemplate, PaCalendarSubscription } from "../../../../shared/personalAssistants";
import { Refusal } from "./mock.config";
import {
  nextRun, seats, mockFingerprint, EMPTY_SUB, subscribedEvents, seedSubscriptions, PAGE, type PaContext,
} from "./mock.state";

export function mockSchedules({ state, core, delay, find, changed, once }: PaContext): Partial<DesktopApi> {
  // ---- calendar subscription (?paCal) ----
  const subs = () => (state.subscriptions ??= seedSubscriptions(state));
  const subscriptionOf = (id: string): PaCalendarSubscription => subs().get(id) ?? EMPTY_SUB;
  const runSync = (id: string, fail: boolean) => {
    setTimeout(() => {
      const s = subs().get(id);
      if (!s?.configured) return;
      const now = new Date().toISOString(), next = new Date(Date.now() + 15 * 60_000).toISOString();
      if (fail) { subs().set(id, { ...s, syncPending: false, lastAttemptAt: now, nextSyncAt: next, lastError: { category: "network", httpStatus: null } }); return; }
      subs().set(id, { ...s, syncPending: false, lastAttemptAt: now, lastSuccessAt: now, nextSyncAt: next, lastError: null, eventCount: 3, skippedCount: 1 });
      const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      state.calendars.set(id, { revision: c.revision + 1, source: `Subscription: ${s.sourceName}`, observedAt: now, events: subscribedEvents() });
      changed(id, "calendar");
    }, 2000);
  };
  /** cutex/schedules/changed (no PA area): the agendas tick, as cutex announces a schedule change. */
  const ownChanged = (targetSessionId: string) => {
    if (!core) return;
    setTimeout(() => core.emitHost("cutex/schedules/changed", { targetSessionId }), 30);
  };
  const template = (assistantId: string, key: string) => {
    const t = state.templates.find((x) => x.id === key && x.template?.assistantId === assistantId);
    if (!t) throw new Refusal("template_not_found");
    return t;
  };
  return {
    async paTemplates(id) {
      await delay();
      find(id);
      return { items: structuredClone(state.templates.filter((t) => t.template?.assistantId === id).sort((a, b) => a.id.localeCompare(b.id))), nextCursor: null };
    },
    async paTemplateConfirm(id, key, input) {
      await delay();
      const out = structuredClone(
        once(input.actionId, [id, key, input], () => {
          const a = find(id);
          if (input.projectRef.instanceId !== state.instance) throw new Refusal("destination_scope_required");
          if (!a.config.projectIds.includes(input.projectRef.projectId)) throw new Refusal("project_out_of_scope");
          if (a.revision !== input.expectedAssistantRevision) throw new Refusal("confirmation_stale");
          const current = seats(core)[input.projectRef.projectId];
          if (!current?.sessionId) throw new Refusal("director_missing");
          if (current.sessionId !== input.confirmedSeat.sessionId || current.epoch !== input.confirmedSeat.epoch) throw new Refusal("director_changed");
          const now = new Date().toISOString();
          if (key === null) {
            const t: PaTemplate = {
              id: `sch-${Math.random().toString(16).slice(2, 14)}`, revision: 1, rule: input.rule, enabled: true, nextRunAt: nextRun(input.rule), createdAt: now, updatedAt: now, deletedAt: null, lastRun: null,
              template: { assistantId: id, assistantRevision: a.revision, projectRef: input.projectRef, templateRevision: 1, confirmedSeat: input.confirmedSeat, task: input.task },
            };
            state.templates.push(t);
            state.runs.set(t.id, []);
            return t;
          }
          const t = template(id, key);
          if (t.deletedAt) throw new Refusal("template_not_found");
          if (t.revision !== input.expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(t, {
            revision: t.revision + 1, rule: input.rule, enabled: true, nextRunAt: nextRun(input.rule), updatedAt: now,
            template: { assistantId: id, assistantRevision: a.revision, projectRef: input.projectRef, templateRevision: t.revision + 1, confirmedSeat: input.confirmedSeat, task: input.task },
          });
          return t;
        }),
      );
      changed(id, "templates");
      return out;
    },
    async paTemplateStop(id, key, how, { actionId, expectedRevision }) {
      await delay();
      const out = structuredClone(
        once(actionId, [id, key, how, expectedRevision], () => {
          const t = template(id, key);
          if (t.revision !== expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(t, { revision: t.revision + 1, enabled: false, nextRunAt: null, updatedAt: new Date().toISOString(), deletedAt: how === "cancel" ? new Date().toISOString() : null });
          return t;
        }),
      );
      changed(id, "templates");
      return out;
    },
    async paTemplateRuns(id, key, q = {}) {
      await delay();
      template(id, key);
      const rows = (state.runs.get(key) ?? []).filter((r) => !q.cursor || r.sequence < Number(q.cursor));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? String(page[page.length - 1]!.sequence) : null };
    },
    async paOwnSchedules(sessionId, q = {}) {
      await delay();
      const rows = state.ownSchedules.filter((x) => x.targetSessionId === sessionId && !x.deletedAt && (!q.cursor || x.id > q.cursor)).sort((a, b) => a.id.localeCompare(b.id));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? page[page.length - 1]!.id : null };
    },
    async paOwnScheduleUpdate(scheduleId, input) {
      await delay();
      const out = structuredClone(
        once(input.actionId, [scheduleId, input], () => {
          const x = state.ownSchedules.find((y) => y.id === scheduleId && !y.deletedAt);
          if (!x) throw new Refusal("not_found");
          if (x.revision !== input.expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(x, { revision: x.revision + 1, message: input.message, rule: input.rule, enabled: input.enabled, nextRunAt: input.enabled ? nextRun(input.rule) : null, updatedAt: new Date().toISOString() });
          return x;
        }),
      );
      ownChanged(out.targetSessionId);
      return out;
    },
    async paOwnScheduleDelete(scheduleId, { actionId, expectedRevision }) {
      await delay();
      const out = structuredClone(
        once(actionId, [scheduleId, expectedRevision], () => {
          const x = state.ownSchedules.find((y) => y.id === scheduleId && !y.deletedAt);
          if (!x) throw new Refusal("not_found");
          if (x.revision !== expectedRevision) throw new Refusal("revision_conflict");
          const now = new Date().toISOString();
          Object.assign(x, { revision: x.revision + 1, enabled: false, nextRunAt: null, updatedAt: now, deletedAt: now });
          return x;
        }),
      );
      ownChanged(out.targetSessionId);
      return out;
    },
    async paOwnScheduleRuns(scheduleId, q = {}) {
      await delay();
      const rows = (state.runs.get(scheduleId) ?? []).filter((r) => !q.cursor || r.sequence < Number(q.cursor));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? String(page[page.length - 1]!.sequence) : null };
    },
    async paCalendar(id) {
      await delay();
      find(id);
      const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      return { revision: c.revision, status: c.source ? "ready" : "disconnected", source: c.source, observedAt: c.observedAt };
    },
    async paCalendarImport(id, { actionId, expectedRevision, snapshot }) {
      await delay();
      return structuredClone(
        once(actionId, [id, expectedRevision, snapshot], () => {
          find(id);
          const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
          if (c.revision !== expectedRevision) throw new Refusal("revision_conflict");
          const next = { revision: c.revision + 1, source: snapshot.source, observedAt: snapshot.observedAt, events: structuredClone(snapshot.events) };
          state.calendars.set(id, next);
          changed(id, "calendar");
          return { revision: next.revision, status: "ready", source: next.source, observedAt: next.observedAt };
        }),
      );
    },
    async paCalendarSubscription(id) {
      await delay();
      find(id);
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarSubscriptionSet(id, { url, sourceName, expectedRevision }) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (s.revision !== expectedRevision) throw new Refusal("revision_conflict");
      // The host keeps the link; the answer names its server only.
      const next: PaCalendarSubscription = { ...EMPTY_SUB, configured: true, sourceName, host: new URL(url).hostname, fingerprint: mockFingerprint(url), syncPending: true, revision: s.revision + 1 };
      subs().set(id, next);
      runSync(id, /fail/i.test(url));
      return structuredClone(next);
    },
    async paCalendarSubscriptionSync(id) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (!s.configured) throw new Refusal("calendar_subscription_not_configured");
      if (!s.syncPending) { subs().set(id, { ...s, syncPending: true }); runSync(id, false); }
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarSubscriptionRemove(id, { expectedRevision }) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (s.revision !== expectedRevision) throw new Refusal("revision_conflict");
      subs().set(id, { ...EMPTY_SUB, revision: s.revision + 1 });
      // Only a calendar that came from the subscription goes with it.
      const c = state.calendars.get(id);
      if (c?.source?.startsWith("Subscription: ")) { state.calendars.set(id, { revision: c.revision + 1, source: null, observedAt: null, events: [] }); changed(id, "calendar"); }
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarClear(id, { actionId, expectedRevision }) {
      await delay();
      return structuredClone(
        once(actionId, [id, expectedRevision, "clear"], () => {
          find(id);
          const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
          if (c.revision !== expectedRevision) throw new Refusal("revision_conflict");
          state.calendars.set(id, { revision: c.revision + 1, source: null, observedAt: null, events: [] });
          changed(id, "calendar");
          return { revision: c.revision + 1, status: "disconnected", source: null, observedAt: null };
        }),
      );
    },
  };
}
