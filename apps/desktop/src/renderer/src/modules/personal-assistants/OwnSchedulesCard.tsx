// The 定期任务 tab's first part (owner 2026-12-02: 小爱 made a daily 9:00 task and the tab said 还没有定期任务): the
// schedules that wake this assistant itself — made by the assistant on the owner's instruction (cutex own_schedule) or
// by the owner. They are owner schedules on the assistant's session (recurring-schedules-v1; the Director coordination
// templates below are the other part). Each: what the assistant is told, when (host time) and the next run, 进行中 /
// 已暂停, the last run, 运行记录. The owner can 修改 (the message and the time), 暂停 / 恢复 and 删除 (click twice). One
// action id per change, kept across a lost reply; a change made elsewhere meanwhile (409) reads the list again.
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { btnFace, btnShape } from "../../components/Button";
import { Button, Section, TextArea } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { RECURRING_SCHEDULES_FEATURE, utf8Bytes, SCHEDULE_MESSAGE_MAX_BYTES, type PaAssistant, type PaOwnSchedule } from "../../../../shared/personalAssistants";
import { hostApi } from "../../lib/hostLists";
import { hostOffset, keepsActionId, newActionId, paErrorCode, STALE_CODES, templateState } from "../../lib/personalAssistants";
import { POLL_MS } from "../../lib/personalAssistantStore";
import { featuresOf, useApp } from "../../store";
import { paErrorText, usePaTick, useVisiblePoll } from "./paHooks";
import { RuleFields } from "./RuleFields";
import { useRuleDraft } from "./ruleDraft";
import { hostTime, ruleText } from "./scheduleText";
import { RunList, RunTag } from "./TemplatesCard";

const MAX_PAGES = 10;
const RUNS_PAGE = 10;

export function OwnSchedulesCard({ hostId, assistant, readOnly }: { hostId: string; assistant: PaAssistant; readOnly: boolean }) {
  const { t } = useI18n();
  const sessionId = assistant.sessionId;
  const supported = useApp((s) => featuresOf(s, hostId).has(RECURRING_SCHEDULES_FEATURE));
  const [items, setItems] = useState<PaOwnSchedule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // cutex/schedules/changed ticks every assistant's agenda on the host.
  const tick = usePaTick(hostId, assistant.id, "agenda", "assistant");
  const load = useCallback(async () => {
    if (!sessionId || !supported) return;
    try {
      const out: PaOwnSchedule[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < MAX_PAGES; i++) {
        const page = await hostApi(hostId).paOwnSchedules(sessionId, { cursor, limit: 100 });
        out.push(...page.items);
        if (!page.nextCursor || page.nextCursor === cursor) break;
        cursor = page.nextCursor;
      }
      setItems(out);
      setError(null);
    } catch (e) {
      setError(paErrorText(e, t));
    }
  }, [hostId, sessionId, supported, t]);
  useEffect(() => {
    void load();
  }, [load, tick]);
  useVisiblePoll(() => void load(), POLL_MS, !!sessionId && supported);
  const take = (saved: PaOwnSchedule) => setItems((cur) => (saved.deletedAt ? (cur ?? []).filter((x) => x.id !== saved.id) : cur?.some((x) => x.id === saved.id) ? cur.map((x) => (x.id === saved.id ? saved : x)) : [...(cur ?? []), saved]));
  const sorted = [...(items ?? [])].filter((x) => !x.deletedAt).sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.createdAt.localeCompare(b.createdAt));
  return (
    <div data-pa-own-schedules="">
      <Section title={t("personal-assistants.ownSchedules.title")} info={t("personal-assistants.ownSchedules.info")}>
        {!supported ? (
          <div className="py-2 text-ui/[inherit] text-subtle" data-pa-own-schedules-unavailable="">{t("personal-assistants.ownSchedules.unavailable")}</div>
        ) : !sessionId ? (
          <div className="py-2 text-ui/[inherit] text-subtle">{t("personal-assistants.ownSchedules.noSession")}</div>
        ) : (
          <>
            {error && <div className="mb-2 text-caption/[inherit] text-danger" role="alert">{t("personal-assistants.templates.loadFailed", { error })}</div>}
            {items && sorted.length === 0 && <div className="py-2 text-ui/[inherit] text-subtle" data-pa-own-schedules-none="">{t("personal-assistants.ownSchedules.none")}</div>}
            <ul className="flex flex-col gap-2">
              {sorted.map((s) =>
                editing === s.id ? (
                  <li key={s.id}>
                    <OwnScheduleForm hostId={hostId} schedule={s} onClose={() => setEditing(null)} onDone={(saved) => (take(saved), setEditing(null))} onStale={() => void load()} />
                  </li>
                ) : (
                  <OwnScheduleRow key={s.id} s={s} hostId={hostId} readOnly={readOnly} onSaved={take} onStale={() => void load()} onEdit={() => setEditing(s.id)} />
                ),
              )}
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}

function OwnScheduleRow({ s, hostId, readOnly, onSaved, onStale, onEdit }: { s: PaOwnSchedule; hostId: string; readOnly: boolean; onSaved(s: PaOwnSchedule): void; onStale(): void; onEdit(): void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState<{ actionId: string; key: string } | null>(null);
  const [runsOpen, setRunsOpen] = useState(false);
  const [full, setFull] = useState(false);
  const state = templateState(s);
  const offset = hostOffset(s);
  const act = async (key: string, run: (actionId: string) => Promise<PaOwnSchedule>) => {
    const actionId = pending?.key === key ? pending.actionId : newActionId("schedule");
    setBusy(true);
    setNote(null);
    try {
      onSaved(await run(actionId));
      setPending(null);
    } catch (e) {
      setPending(keepsActionId(e) ? { actionId, key } : null);
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        onStale();
        setNote({ tone: "warn", text: paErrorText(e, t) });
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const toggle = () => {
    if (!s.rule) return;
    const input = { expectedRevision: s.revision, targetSessionId: s.targetSessionId, message: s.message, rule: s.rule, enabled: !s.enabled };
    void act(`toggle\n${JSON.stringify(input)}`, (actionId) => hostApi(hostId).paOwnScheduleUpdate(s.id, { actionId, ...input }));
  };
  const remove = () => void act(`delete\n${s.revision}`, (actionId) => hostApi(hostId).paOwnScheduleDelete(s.id, { actionId, expectedRevision: s.revision }));
  const long = s.message.length > 160 || s.message.includes("\n");
  return (
    <li className="rounded-lg border border-border px-3 py-2" data-pa-own-schedule={s.id} data-pa-own-schedule-state={state}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 truncate text-ui/[inherit] font-medium" data-pa-own-schedule-rule="">{ruleText(t, s.rule)}</span>
        <Tag tone={state === "active" ? "ok" : "attention"}>{t(`personal-assistants.templates.state.${state}` as const)}</Tag>
        <span className="flex-1" />
        {!readOnly && (
          <>
            {s.rule && <Button disabled={busy} onClick={onEdit}>{t("personal-assistants.templates.edit")}</Button>}
            {s.rule && <Button disabled={busy} onClick={toggle}>{t(s.enabled ? "personal-assistants.templates.pause" : "personal-assistants.templates.resume")}</Button>}
            <ArmedButton shape={btnShape()} idle={btnFace({ variant: "secondary" })} hint={t("personal-assistants.ownSchedules.deleteHint")} disabled={busy} onConfirm={remove} testId="pa-own-schedule-delete">
              {t("personal-assistants.ownSchedules.delete")}
            </ArmedButton>
          </>
        )}
      </div>
      <p className={`selectable mt-1 text-ui/[inherit] break-words whitespace-pre-wrap text-muted ${full ? "" : "line-clamp-3"}`} data-pa-own-schedule-message="">{s.message}</p>
      {long && (
        <button type="button" className="press rounded-sm text-caption/[inherit] text-accent" onClick={() => setFull(!full)} data-pa-own-schedule-more="">
          {t(full ? "personal-assistants.ownSchedules.less" : "personal-assistants.ownSchedules.more")}
        </button>
      )}
      <div className="mt-0.5 text-caption/[inherit] text-subtle" data-pa-own-schedule-next="">
        {s.enabled && s.nextRunAt ? t("personal-assistants.templates.next", { at: hostTime(t, s.nextRunAt, offset) }) : t("personal-assistants.templates.nextNone")}
      </div>
      {note && <div className={`mt-1 text-caption/[inherit] ${note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-own-schedule-note={note.tone}>{note.text}</div>}
      <button type="button" className="press mt-1 flex items-center gap-1 rounded-sm text-caption/[inherit] text-subtle hover:text-foreground" aria-expanded={runsOpen} onClick={() => setRunsOpen(!runsOpen)} data-pa-own-schedule-runs-toggle="">
        {runsOpen ? <Icon name="expand" size="xs" /> : <Icon name="collapsed" size="xs" />}
        {t("personal-assistants.templates.runsShow")}
        {s.lastRun && !runsOpen && <span className="ml-1"><RunTag run={s.lastRun} /></span>}
        {!s.lastRun && !runsOpen && <span className="ml-1">{t("personal-assistants.ownSchedules.notRunYet")}</span>}
      </button>
      {runsOpen && <RunList load={(cursor) => hostApi(hostId).paOwnScheduleRuns(s.id, { cursor, limit: RUNS_PAGE })} tpl={s} offset={offset} />}
    </li>
  );
}

function OwnScheduleForm({ hostId, schedule, onDone, onClose, onStale }: { hostId: string; schedule: PaOwnSchedule; onDone(s: PaOwnSchedule): void; onClose(): void; onStale(): void }) {
  const { t } = useI18n();
  const draft = useRuleDraft(schedule.rule ?? { kind: "daily", time: "09:00" });
  const [message, setMessage] = useState(schedule.message);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ actionId: string; key: string } | null>(null);
  const tooLong = utf8Bytes(message) > SCHEDULE_MESSAGE_MAX_BYTES;
  const ready = !!draft.rule && !!message.trim() && !tooLong && !busy;
  const submit = async () => {
    if (!draft.rule) return;
    const input = { expectedRevision: schedule.revision, targetSessionId: schedule.targetSessionId, message, rule: draft.rule, enabled: schedule.enabled };
    const key = JSON.stringify(input);
    const actionId = pending?.key === key ? pending.actionId : newActionId("schedule");
    setBusy(true);
    setError(null);
    try {
      const saved = await hostApi(hostId).paOwnScheduleUpdate(schedule.id, { actionId, ...input });
      setPending(null);
      onDone(saved);
    } catch (e) {
      setPending(keepsActionId(e) ? { actionId, key } : null);
      if (STALE_CODES.has(paErrorCode(e) ?? "")) onStale();
      setError(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const locked = busy || !!pending;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2" data-pa-own-schedule-form={schedule.id}>
      <div className="mb-1 text-ui/[inherit] font-medium">{t("personal-assistants.templates.edit")}</div>
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-1">
        <span className="pt-1 text-caption/[inherit] text-subtle">{t("personal-assistants.ownSchedules.form.message")}</span>
        <TextArea value={message} onChange={setMessage} rows={5} width="w-full" label={t("personal-assistants.ownSchedules.form.message")} disabled={locked} />
        <span className="pt-1 text-caption/[inherit] text-subtle">{t("personal-assistants.templates.form.rule")}</span>
        <div className="min-w-0">
          <RuleFields draft={draft} disabled={locked} />
          {draft.kind !== "interval" && <div className="mt-0.5 text-caption/[inherit] text-subtle">{t("personal-assistants.templates.form.timeHint")}</div>}
        </div>
      </div>
      {tooLong && <div className="mt-1 text-caption/[inherit] text-danger">{t("personal-assistants.ownSchedules.form.tooLong")}</div>}
      {error && <div className="mt-1 text-caption/[inherit] text-danger" role="alert" data-pa-own-schedule-error="">{error}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button primary disabled={!ready} onClick={() => void submit()}>{pending ? t("personal-assistants.form.retry") : t("personal-assistants.ownSchedules.form.save")}</Button>
        <Button onClick={onClose} disabled={busy}>{t("personal-assistants.templates.form.close")}</Button>
      </div>
    </div>
  );
}
