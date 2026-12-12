// 工作目录: 原目录 / 独立工作树 for a new agent or a fork (cutex managed-worktrees-create-v1). The base is the source's
// committed HEAD read through the daemon's Git status (no git in the renderer); the copy holds committed content only.
import { shortObjectId } from "@cutex-desktop/cutex-client/worktrees";
import { useI18n } from "../i18n";
import type { WorktreeBase, WorktreeChoice as Choice } from "../lib/managedWorktrees";
import { useHostLook } from "../lib/useHostScope";
import { InfoTip, Segmented } from "./settings/Form";

export function WorktreeChoice({ value, onChange, base, hostId, fork, blocked, disabled }: {
  value: Choice;
  onChange(value: Choice): void;
  base: WorktreeBase;
  /** The host the worktree is made on (目标主机). */
  hostId: string;
  /** Fork wording: 沿用原目录. */
  fork?: boolean;
  blocked?: string | null;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const label = t("worktree.choice.label");
  const off = !!blocked || !!disabled;
  const hostLabel = useHostLook(hostId)?.label ?? hostId;
  return (
    <div className="space-y-1.5" data-worktree-choice="">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex items-center gap-1 text-xs text-muted">{label}<InfoTip>{t("worktree.choice.info")}</InfoTip></span>
        <Segmented<Choice> label={label} value={blocked ? "source" : value} disabled={off} onChange={onChange}
          options={[{ value: "source", label: t(fork ? "worktree.choice.sourceFork" : "worktree.choice.source") }, { value: "worktree", label: t("worktree.choice.worktree") }]} />
      </div>
      {blocked && <p role="status" className="text-xs text-subtle">{blocked}</p>}
      {!blocked && value === "worktree" && <WorktreeBaseLines base={base} hostLabel={hostLabel} />}
    </div>
  );
}

function WorktreeBaseLines({ base, hostLabel }: { base: WorktreeBase; hostLabel: string }) {
  const { t } = useI18n();
  if (base.state === "loading") return <p role="status" className="text-xs text-subtle">{t("worktree.baseLoading")}</p>;
  if (base.state === "error") return <p role="alert" className="text-xs text-danger">{t("worktree.baseError", { error: base.error instanceof Error ? base.error.message : String(base.error) })}</p>;
  if (base.state !== "ready") return null;
  return (
    <div className="space-y-1 text-xs">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
        <dt className="text-subtle">{t("worktree.base")}</dt>
        <dd className="flex min-w-0 items-center gap-1.5" title={base.subject ? `${base.sha}\n${base.subject}` : base.sha} data-worktree-base={base.sha}>
          <span className="selectable font-mono">{shortObjectId(base.sha)}</span>
          <span className="min-w-0 truncate text-muted">· {base.branch ?? t("worktree.baseDetached")}</span>
        </dd>
        <dt className="text-subtle">{t("worktree.host")}</dt>
        <dd className="min-w-0 truncate">{hostLabel}</dd>
      </dl>
      {base.dirty && <p role="note" className="text-warn" data-worktree-dirty="">{t("worktree.dirty")}</p>}
    </div>
  );
}
