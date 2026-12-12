// A project pause on a member (lib/projectPause; owner 2026-11-29, 2026-12-02): the sidebar row and conversation
// header tag 「项目已暂停」 — worded apart from the agent's own 已暂停, and kept while the agent's own pause comes and
// goes (继续 on a member cannot lift the project's pause, so its tag never flips back and forth) — with who paused the
// project (the owner or the Director by name) in its tooltip; the queue card's row with 恢复项目 (one click: every
// member of the project goes on); the project header's 已暂停 (sidebar group, one-row project, 项目视图). Without the
// project's run control on this host, or when cutex says the owner cannot resume it here, the button is disabled with why.
import { useState } from "react";
import { CirclePause } from "lucide-react";
import { useI18n } from "../i18n";
import { pauserText, resumeProject, useProjectPause, useProjectPauser, usePausedProject, useRunControl } from "../lib/projectPause";
import { useAgentPause } from "../lib/agentPause";
import { btnFace, btnShape } from "./Button";
import { InfoTip } from "./settings/Form";
import { Tag } from "./Tag";

/** 项目已暂停 beside the agent's name; the agent's own 已暂停 tag yields to it (lib AgentPauseTag). */
export function ProjectPauseTag({ hostId, sessionId }: { hostId: string | null | undefined; sessionId: string }) {
  const { t } = useI18n();
  const pause = useProjectPause(hostId, sessionId);
  const own = useAgentPause(hostId, sessionId);
  const by = useProjectPauser(hostId, pause?.projectId, pause?.pauseId);
  if (!pause) return null;
  const hint = [
    pauserText(by, pause.name),
    t(pause.pausing ? "projectPause.tagHint.pausing" : "projectPause.tagHint.paused"),
    own ? t(own.by === "owner" ? "projectPause.alsoOwnByYou" : "projectPause.alsoOwn") : "",
    pause.more ? t("projectPause.more", { n: pause.more }) : "",
  ].filter(Boolean).join("\n");
  return (
    <Tag fit className="flex-1 max-w-max" tone="attention" data-tip={hint} data-project-pause={pause.pausing ? "pausing" : "paused"} data-project-pause-by={by?.kind}>
      {t("projectPause.tag.project")}
    </Tag>
  );
}

/** The queue card's row: ❚❚ 项目「X」已暂停 (i) · 恢复项目. */
export function ProjectPausedSection({ hostId, sessionId, railed = false }: { hostId: string; sessionId: string; railed?: boolean }) {
  const { t } = useI18n();
  const pause = useProjectPause(hostId, sessionId);
  const own = useAgentPause(hostId, sessionId);
  const by = useProjectPauser(hostId, pause?.projectId, pause?.pauseId);
  if (!pause) return null;
  const info = [
    pauserText(by, pause.name),
    t("projectPause.sectionInfo", { project: pause.name }),
    own ? t(own.by === "owner" ? "projectPause.alsoOwnByYou" : "projectPause.alsoOwn") : "",
    pause.more ? t("projectPause.more", { n: pause.more }) : "",
  ].filter(Boolean).join("\n");
  return (
    <div className={`flex min-w-0 ${railed ? "" : "pl-0.5"}`} data-testid="project-paused" data-project-pause={pause.pausing ? "pausing" : "paused"}>
      <div className="flex h-6 min-w-0 flex-1 items-center gap-1.5 pr-1 text-caption/[inherit] text-warn-text">
        <span className="flex w-4 shrink-0 items-center justify-center self-stretch text-[8px] leading-none" aria-hidden>
          ❚❚
        </span>
        <span className="min-w-0 truncate">{t(pause.pausing ? "projectPause.section.pausing" : "projectPause.section.paused", { project: pause.name })}</span>
        <InfoTip>{info}</InfoTip>
        <span className="flex-1" />
        <ResumeProjectButton hostId={hostId} projectId={pause.projectId} pauseId={pause.pauseId} name={pause.name} />
      </div>
    </div>
  );
}

/**
 * A project header's ⏸ (sidebar group, one-row project; an icon like its ★ and muted bell, so the name keeps its room):
 * 已暂停, who paused it and where 恢复项目 is, in the tooltip.
 */
export function ProjectPausedMark({ hostId, projectId }: { hostId: string; projectId: string }) {
  const { t } = useI18n();
  const paused = usePausedProject(hostId, projectId);
  const by = useProjectPauser(hostId, paused?.projectId, paused?.pauseId);
  if (!paused) return null;
  return (
    <span className="flex shrink-0 items-center text-warn" role="img" aria-label={t("projectPause.mark")} data-tip={`${t("projectPause.mark")} · ${pauserText(by, paused.name)}\n${t("projectPause.markHint")}`} data-project-paused-mark="" data-project-pause-by={by?.kind}>
      <CirclePause size={11} aria-hidden />
    </span>
  );
}

/** 项目视图's header: 已暂停 (i) · 恢复项目. */
export function ProjectPausedHeader({ hostId, projectId }: { hostId: string; projectId: string }) {
  const { t } = useI18n();
  const paused = usePausedProject(hostId, projectId);
  const by = useProjectPauser(hostId, paused?.projectId, paused?.pauseId);
  if (!paused) return null;
  return (
    <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-warn-text" data-testid="project-view-paused" data-project-pause-by={by?.kind}>
      <span className="shrink-0 text-[8px] leading-none" aria-hidden>
        ❚❚
      </span>
      <span className="min-w-0 truncate">{pauserText(by, paused.name)}</span>
      <InfoTip>{t("projectPause.headerInfo")}</InfoTip>
      <span className="flex-1" />
      <ResumeProjectButton hostId={hostId} projectId={paused.projectId} pauseId={paused.pauseId} name={paused.name} />
    </div>
  );
}

function ResumeProjectButton({ hostId, projectId, pauseId, name }: { hostId: string; projectId: string; pauseId: string; name: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const control = useRunControl(hostId, projectId, pauseId);
  // Unreadable now: 恢复项目 reads again and says what happened.
  const allowed = control.state === "ok" ? control.resume : control.state === "absent" ? false : control.state === "loading" ? null : true;
  if (allowed === false) {
    return (
      <button type="button" disabled className="shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-xs text-muted opacity-60" data-tip={t("projectPause.cannotResume", { project: name })} data-testid="project-resume" data-blocked="">
        {t("projectPause.tag.paused")}
      </button>
    );
  }
  return (
    // owner 2026-12-05 (「二次确认太过分」): one click. Resuming only lets the members go on (nothing running is
    // interrupted) and 暂停 is there again to take it back.
    <button
      type="button"
      className={`${btnShape({ size: "sm" })} ${btnFace({ variant: "secondary" })}`}
      disabled={busy || allowed === null}
      onClick={() => {
        setBusy(true);
        void resumeProject(hostId, projectId, name).finally(() => setBusy(false));
      }}
      data-testid="project-resume"
    >
      {t("projectPause.resume")}
    </button>
  );
}
