// 协助本项目的助理 (lib/projectAssistants; owner 2026-12-02): the 智能体 tab's card — avatar, name, host, online, role
// (协调 / 代你确认) — and 项目视图's one-line form. Read-only: the owner sees who helps; there is no button to send a
// request on the Director's behalf. (i) says the Director can send a request or leave a note, not delegate.
import { Fragment } from "react";
import { useI18n } from "../i18n";
import type { ProjectAssistant } from "@cutex-desktop/cutex-client";
import { hostLabelByIdentity, useProjectAssistants } from "../lib/projectAssistants";
import { useApp } from "../store";
import { Avatar } from "./Avatar";
import { InfoTip } from "./settings/Form";
import { Tag } from "./Tag";

function OnlineDot({ online }: { online: boolean | null }) {
  const { t } = useI18n();
  const label = t(online === true ? "projectAssistants.online" : online === false ? "projectAssistants.offline" : "projectAssistants.onlineUnknown");
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-caption/[inherit] text-subtle" data-online={online === null ? "unknown" : String(online)}>
      <span className={`size-1.5 rounded-full ${online === true ? "bg-ok" : online === false ? "bg-subtle" : "border border-subtle"}`} aria-hidden />
      {label}
    </span>
  );
}

function Row({ a }: { a: ProjectAssistant }) {
  const { t } = useI18n();
  const host = useApp((s) => hostLabelByIdentity(s, a.hostId)) ?? a.hostId;
  const actions = a.requestableActions.map((x) => t(x === "sendRequest" ? "projectAssistants.action.sendRequest" : "projectAssistants.action.leaveNote")).join(t("projectAssistants.actionJoin"));
  return (
    <li className="flex min-w-0 items-center gap-2.5 px-4 py-2" data-project-assistant={a.sessionId}>
      <Avatar name={a.displayName} seed={a.sessionId} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-ui font-medium text-foreground">{a.displayName}</span>
          <Tag data-project-assistant-role={a.projectRole} data-tip={t(a.projectRole === "coordinate" ? "projectAssistants.roleHint.coordinate" : "projectAssistants.roleHint.confirmForYou")}>
            {t(a.projectRole === "coordinate" ? "projectAssistants.role.coordinate" : "projectAssistants.role.confirmForYou")}
          </Tag>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-caption/[inherit] text-subtle">
          <span className="max-w-[45%] shrink-0 truncate">{host}</span>
          <OnlineDot online={a.online} />
          {actions && <span className="min-w-0 truncate" data-project-assistant-actions="">{t("projectAssistants.directorCan", { actions })}</span>}
        </div>
      </div>
    </li>
  );
}

/** The 智能体 tab's card (nothing on a host without the route or personal assistants). */
/**
 * `heading`: the 项目 page's 成员 (owner 2026-12-03, project page v2): the title over the card, as on 概览
 * (components/OverviewSection); otherwise inside it.
 */
export function ProjectAssistantsCard({ hostId, projectId, heading = false }: { hostId: string; projectId: string; heading?: boolean }) {
  const { t } = useI18n();
  const { view, retry } = useProjectAssistants(hostId, projectId);
  if (view.state === "absent") return null;
  const title = (
    <>
      {t("projectAssistants.title")}
      <InfoTip>{t("projectAssistants.info")}</InfoTip>
      {view.state === "ok" && <span className="ml-1 font-normal text-subtle tabular-nums">{view.items.length}</span>}
    </>
  );
  // With `heading` (the project page's 成员): one block, its title like OverviewHeading; the page spaces the blocks.
  const Wrap = heading ? "div" : Fragment;
  return (
    <Wrap>
    {heading && <h3 className="mb-2 flex min-w-0 items-center gap-1.5 text-sm font-semibold">{title}</h3>}
    <section className={`rounded-xl border border-border bg-surface ${heading ? "pt-1.5" : "mb-3"}`} data-testid="project-assistants" data-state={view.state}>
      {!heading && <div className="flex items-center gap-1 px-4 pt-3 pb-1.5 text-xs font-semibold text-muted">{title}</div>}
      {view.state === "loading" && <p className="px-4 pb-3 text-caption/[inherit] text-subtle">{t("projectAssistants.loading")}</p>}
      {view.state === "error" && (
        <p className="flex items-center gap-2 px-4 pb-3 text-caption/[inherit] text-warn-text" data-testid="project-assistants-error" title={view.message}>
          {t("projectAssistants.error")}
          <button type="button" onClick={retry} className="underline">{t("projectAssistants.retry")}</button>
        </p>
      )}
      {view.state === "ok" && (view.items.length ? (
        <ul className="pb-1">{view.items.map((a) => <Row key={`${a.hostId}\n${a.sessionId}`} a={a} />)}</ul>
      ) : (
        <p className="px-4 pb-3 text-caption/[inherit] text-subtle" data-testid="project-assistants-empty">{t("projectAssistants.empty")}</p>
      ))}
    </section>
    </Wrap>
  );
}

/** 项目视图's header line: 协助：Kai · 协调 … (i). Only when there is someone (or a failure to retry). */
export function ProjectAssistantsLine({ hostId, projectId }: { hostId: string; projectId: string }) {
  const { t } = useI18n();
  const { view, retry } = useProjectAssistants(hostId, projectId);
  if (view.state === "error") {
    return (
      <div className="mt-1.5 flex items-center gap-2 text-meta/[inherit] text-warn-text" data-testid="project-view-assistants-error" title={view.message}>
        {t("projectAssistants.error")}
        <button type="button" onClick={retry} className="underline">{t("projectAssistants.retry")}</button>
      </div>
    );
  }
  if (view.state !== "ok" || !view.items.length) return null;
  return (
    <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-muted" data-testid="project-view-assistants">
      <span className="shrink-0">{t("projectAssistants.short")}</span>
      {view.items.slice(0, 3).map((a) => (
        <span key={`${a.hostId}\n${a.sessionId}`} className="inline-flex min-w-0 items-center gap-1" data-tip={`${a.displayName} · ${t(a.projectRole === "coordinate" ? "projectAssistants.role.coordinate" : "projectAssistants.role.confirmForYou")}`}>
          <Avatar name={a.displayName} seed={a.sessionId} size={16} />
          <span className="min-w-0 truncate">{a.displayName}</span>
          <span className="text-subtle">· {t(a.projectRole === "coordinate" ? "projectAssistants.role.coordinate" : "projectAssistants.role.confirmForYou")}</span>
        </span>
      ))}
      {view.items.length > 3 && <span className="shrink-0 text-subtle">+{view.items.length - 3}</span>}
      <InfoTip>{t("projectAssistants.info")}</InfoTip>
    </div>
  );
}
