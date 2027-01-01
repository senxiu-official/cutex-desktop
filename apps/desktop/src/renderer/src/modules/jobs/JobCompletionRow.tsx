// 作业结束 (timeline gallery 2026-12-05): a Job Service completion as one localized line (作业 · what ran ·
// result · exit code · time), opening the job on the 作业 page; the event's model text stays the fallback.
import { Icon } from "@cutex-desktop/ui-icons";
import type { ExternalMessage } from "../../lib/timeline";
import { DelegationGlyph } from "../../components/DelegationParts";
import { useI18n } from "../../i18n";
import { formatSpan } from "../../lib/delegations";
import { EVENT_ICONS } from "../../lib/eventIcons";
import { useJobWord } from "../../lib/jobsView";
import { services } from "../app";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { jobCompletionOf } from "./jobCompletion";

const TONE = { danger: "text-danger", warn: "text-warn", green: "text-muted", accent: "text-muted", muted: "text-muted", neutral: "text-muted" } as const;

export function JobCompletionRow({ message }: { message: ExternalMessage; sessionId: string; readOnly: boolean }) {
  const { t } = useI18n();
  const word = useJobWord();
  const job = jobCompletionOf(message.data);
  if (!job) return <TimelineRowFallback />;
  const { status } = job;
  // 失败 with a nonzero code also names the code (退出码 N alone is already the word of an exited job).
  const code = status.key === "failed" && job.exitCode !== null && job.exitCode !== 0 ? t("jobs.status.exitCode", { code: job.exitCode }) : null;
  const tip = [job.actionId, job.jobId, job.reason ? t("jobs.completion.reason", { reason: job.reason }) : null].filter(Boolean).join("\n");
  return (
    <div className="my-0.5 min-w-0 max-w-full text-xs" data-job-completion={job.jobId}>
      <button
        type="button"
        onClick={() => services.ui.openPage("jobs.page", { scope: "done", q: job.jobId })}
        data-tip={tip}
        aria-label={t("jobs.completion.open")}
        className="group/job flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden text-left text-muted hover:text-foreground"
      >
        <EVENT_ICONS.task size={14} className="shrink-0 text-accent" data-event-icon="task" />
        <span className="shrink-0">{t("system.job")}</span>
        <span className="min-w-0 truncate font-medium text-foreground">{job.actionId}</span>
        <span className="inline-flex shrink-0 items-center gap-1">
          <DelegationGlyph glyph={status.glyph} tone={status.tone} />
          <span className={TONE[status.tone]}>{word(status)}</span>
        </span>
        {code && <span className="shrink-0 text-subtle">· {code}</span>}
        {job.seconds !== null && <span className="shrink-0 text-subtle tabular-nums">· {t("jobs.col.duration")} {formatSpan(job.seconds)}</span>}
        <span className="ml-auto inline-flex shrink-0 items-center text-subtle group-hover/job:text-foreground">
          {t("jobs.completion.view")}
          <Icon name="forward" size="sm" />
        </span>
      </button>
    </div>
  );
}
