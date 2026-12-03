// Settings → Profiles → 额度 → 自动使用重置券 (cutex profile-reset-credit-schedule, owner 2026-12-01): 关 / 到期前 N 分钟 /
// 指定某张券在某个时间用（一次）, saved against the revision shown; each credit with its expiry and planned use (this
// computer's time zone); a hint when the same account also uses credits automatically on a paired host (nothing is
// blocked: cutex skips a credit already used); and the history of automatic uses. Shown only where cutex announces
// the feature and says the Profile is supported; nothing changes on other hosts.
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { atOfLocalInput, defaultAt, forbiddenScheduleError, localInputOf, scheduleStateText, scheduleStateTone, scheduleTime, useResetSchedule } from "../lib/resetCreditSchedule";
import { enabledElsewhere, RESET_SCHEDULE_DEFAULT_MINUTES, RESET_SCHEDULE_MINUTES, samePolicy, validAt, type ResetSchedulePolicy } from "../../../shared/resetCreditSchedule";
import { Button, InfoTip, NumberField, Segmented, Select, SettingRow } from "./settings/Form";

type Note = { tone: "ok" | "warn" | "error"; text: string };
const HISTORY_SHOWN = 5;

export function ResetCreditSchedule({ hostId, profile }: { hostId: string; profile: string }) {
  const { t, locale } = useI18n();
  const { view, error, reload, save, checking } = useResetSchedule(hostId, profile, true);
  const [draft, setDraft] = useState<ResetSchedulePolicy | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  // A fresh read (or a save) shows what cutex holds; the draft starts from it.
  useEffect(() => setDraft(view ? view.policy : null), [view]);
  if (view === undefined) {
    if (!error) return null;
    // Root only: another connection (a paired device) is told so, without a retry.
    if (forbiddenScheduleError(error)) return (
      <SettingRow source="host" agents="none" readOnly label={t("resetSchedule.title")}>
        <span className="text-xs text-subtle" data-testid="reset-schedule-forbidden">{t("resetSchedule.rootOnly")}</span>
      </SettingRow>
    );
    return (
      <SettingRow source="host" agents="none" readOnly label={t("resetSchedule.title")}>
        <span className="text-xs text-danger" data-testid="reset-schedule-error">
          {t("resetSchedule.readFailed", { error })}
          <button type="button" className="press ml-2 text-accent hover:underline" onClick={() => void reload()}>{t("resetSchedule.retry")}</button>
        </span>
      </SettingRow>
    );
  }
  if (!view || !view.supported || !draft) return null;
  const credits = [...view.credits].sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
  const usable = credits.filter((c) => c.status === "available" && c.resetsLeft > 0);
  const changed = !samePolicy(draft, view.policy);
  const atCredit = draft.mode === "at" ? credits.find((c) => c.id === draft.creditId) : undefined;
  const atBad = draft.mode === "at" && (!atCredit || !validAt(draft.at, atCredit));
  const minutesBad = draft.mode === "beforeExpiry" && (draft.minutes < RESET_SCHEDULE_MINUTES[0] || draft.minutes > RESET_SCHEDULE_MINUTES[1]);
  const pick = (mode: ResetSchedulePolicy["mode"]) => {
    setNote(null);
    if (mode === "off") return setDraft({ mode: "off" });
    if (mode === "beforeExpiry") return setDraft(view.policy.mode === "beforeExpiry" ? view.policy : { mode: "beforeExpiry", minutes: RESET_SCHEDULE_DEFAULT_MINUTES });
    if (view.policy.mode === "at") return setDraft(view.policy);
    const first = usable[0];
    setDraft(first ? { mode: "at", creditId: first.id, at: defaultAt(first.expiresAt) } : { mode: "at", creditId: "", at: defaultAt(null) });
  };
  const submit = async () => {
    setBusy(true);
    setNote(null);
    const r = await save(draft);
    setBusy(false);
    setNote(r.ok ? { tone: "ok", text: t("resetSchedule.saved") } : r.stale ? { tone: "warn", text: t("resetSchedule.stale") }
      : { tone: "error", text: r.invalidSchedule ? t("resetSchedule.whenBad") : t("resetSchedule.failed", { error: r.error }) });
  };
  const elsewhere = enabledElsewhere(view);
  const unknown = view.pairedHosts.filter((h) => h.status === "unknown");
  const titleOf = (id: string) => credits.find((c) => c.id === id)?.title ?? t("resets.creditTitle");
  const history = allHistory ? view.history : view.history.slice(0, HISTORY_SHOWN);
  return (
    <div data-testid="reset-schedule" data-reset-schedule-mode={view.policy.mode}>
      <SettingRow source="host" agents="none" label={t("resetSchedule.title")} info={t("resetSchedule.info")}
        hint={elsewhere.length || unknown.length ? (
          <span className="flex flex-col" data-testid="reset-schedule-elsewhere">
            {elsewhere.length > 0 && (
              <span className="inline-flex items-center">
                {t("resetSchedule.elsewhere", { hosts: elsewhere.map((h) => h.label).join("、") })}
                <InfoTip>{t("resetSchedule.elsewhereTip")}</InfoTip>
              </span>
            )}
            {unknown.length > 0 && <span data-reset-schedule-checking={checking ? "" : undefined}>{t(checking ? "resetSchedule.checkingHosts" : "resetSchedule.unknownHosts", { hosts: unknown.map((h) => h.label).join("、") })}</span>}
          </span>
        ) : undefined}>
        <Segmented<ResetSchedulePolicy["mode"]> value={draft.mode} disabled={busy} label={t("resetSchedule.title")} onChange={pick}
          options={[
            { value: "off", label: t("resetSchedule.mode.off"), title: t("resetSchedule.mode.offTip") },
            { value: "beforeExpiry", label: t("resetSchedule.mode.beforeExpiry"), title: t("resetSchedule.mode.beforeExpiryTip") },
            { value: "at", label: t("resetSchedule.mode.at"), title: t("resetSchedule.mode.atTip") },
          ]} />
      </SettingRow>
      {draft.mode === "beforeExpiry" && (
        <SettingRow source="host" agents="none" label={t("resetSchedule.minutes")}>
          <NumberField value={draft.minutes} range={RESET_SCHEDULE_MINUTES} unit={t("resetSchedule.minutesUnit")} disabled={busy} label={t("resetSchedule.minutes")}
            onCommit={(v) => setDraft({ mode: "beforeExpiry", minutes: v ?? RESET_SCHEDULE_DEFAULT_MINUTES })} />
        </SettingRow>
      )}
      {draft.mode === "at" && (
        usable.length === 0 && !atCredit ? (
          <SettingRow source="host" agents="none" readOnly label={t("resetSchedule.credit")}>
            <span className="text-xs text-subtle">{t("resetSchedule.noCredits")}</span>
          </SettingRow>
        ) : (
          <>
            <SettingRow source="host" agents="none" label={t("resetSchedule.credit")}>
              <Select value={draft.creditId} disabled={busy} label={t("resetSchedule.credit")} width="w-64"
                options={(atCredit && !usable.includes(atCredit) ? [atCredit, ...usable] : usable).map((c) => ({
                  value: c.id,
                  label: [c.title ?? t("resets.creditTitle"), c.expiresAt ? t("resetSchedule.expires", { at: scheduleTime(c.expiresAt, locale) }) : t("resetSchedule.noExpiry")].join(" · "),
                }))}
                onChange={(id) => setDraft({ mode: "at", creditId: id, at: draft.at })} />
            </SettingRow>
            <SettingRow source="host" agents="none" label={t("resetSchedule.when")} hint={atBad ? <span className="text-danger" data-testid="reset-schedule-at-bad">{t("resetSchedule.whenBad")}</span> : undefined}>
              <input type="datetime-local" aria-label={t("resetSchedule.when")} disabled={busy} value={localInputOf(draft.at)} data-testid="reset-schedule-at"
                onChange={(e) => { const at = atOfLocalInput(e.target.value); if (at !== null) setDraft({ mode: "at", creditId: draft.creditId, at }); }}
                className="h-7 rounded-md border border-border bg-surface px-2 text-xs" />
            </SettingRow>
          </>
        )
      )}
      {(changed || note) && (
        <div className="flex items-center justify-end gap-2 py-2" data-testid="reset-schedule-actions">
          {note && <span className={`text-xs ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-reset-schedule-note={note.tone}>{note.text}</span>}
          {changed && (
            <>
              <Button disabled={busy} onClick={() => (setDraft(view.policy), setNote(null))}>{t("resetSchedule.revert")}</Button>
              <Button primary disabled={busy || atBad || minutesBad} onClick={() => void submit()}>{t("resetSchedule.save")}</Button>
            </>
          )}
        </div>
      )}
      {credits.length > 0 && (
        <SettingRow source="host" agents="none" readOnly label={t("resetSchedule.credits")}>
          <span className="flex flex-col items-end gap-0.5 text-right text-xs" data-testid="reset-schedule-credits">
            {credits.map((c) => (
              <span key={c.id} data-reset-credit={c.id} data-reset-planned={c.scheduledAt ?? ""}>
                <span className="whitespace-nowrap">{c.title ?? t("resets.creditTitle")}</span>
                <span className="whitespace-nowrap text-subtle"> · {c.expiresAt ? t("resetSchedule.expires", { at: scheduleTime(c.expiresAt, locale) }) : t("resetSchedule.noExpiry")}</span>
                <span className={`whitespace-nowrap ${c.scheduledAt ? "text-accent" : "text-subtle"}`}> · {c.scheduledAt ? t("resetSchedule.planned", { at: scheduleTime(c.scheduledAt, locale) }) : t("resetSchedule.notPlanned")}</span>
              </span>
            ))}
          </span>
        </SettingRow>
      )}
      <SettingRow source="host" agents="none" readOnly label={t("resetSchedule.history")}>
        <span className="flex flex-col items-end gap-0.5 text-right text-xs" data-testid="reset-schedule-history">
          {view.history.length === 0 && <span className="text-subtle">{t("resetSchedule.historyNone")}</span>}
          {history.map((e, i) => {
            const tone = scheduleStateTone(e.state);
            return (
              <span key={`${e.creditId}-${e.at}-${i}`} data-reset-history={e.state}>
                <span className="whitespace-nowrap text-subtle">{scheduleTime(e.at, locale)} · {e.creditId ? `${titleOf(e.creditId)} · ` : ""}</span>
                <span className={`whitespace-nowrap ${tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : "text-muted"}`}>{scheduleStateText(e.state, t)}</span>
              </span>
            );
          })}
          {view.history.length > HISTORY_SHOWN && (
            <button type="button" className="press text-accent hover:underline" onClick={() => setAllHistory(!allHistory)} data-testid="reset-schedule-history-more">
              {allHistory ? t("resetSchedule.historyLess") : t("resetSchedule.historyMore", { n: view.history.length })}
            </button>
          )}
        </span>
      </SettingRow>
    </div>
  );
}
