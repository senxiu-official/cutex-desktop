// 项目 › 构筑 › 历史 (design §3.7): the project's command receipts, newest first — saves, switches, turning off — with
// who and when. A save opens to its differences from another version (the one in use by default) and 恢复这一版
// (enable that saved revision again: the host re-checks it against today's members and permissions; then 撤销).
import { useState } from "react";
import { Button } from "../../components/Button";
import { Tag } from "../../components/Tag";
import { Select } from "../../components/settings/Form";
import { Who } from "../../components/Parties";
import { useI18n } from "../../i18n";
import { useOwnerDocument } from "../../lib/ownerContext";
import type { Head, Policy, Receipt, Rule } from "../../../../shared/workModes";
import { workModesErrorText } from "./errors";
import { NODE_STATE_KEY } from "./labels";
import { changeKind, diffPolicies, emptyDiff, savedPolicy, whenText, type ChangeKind } from "./model";
import { SubjectName } from "./parts";
import { loadHistory, useDetail, useHistory } from "./store";
import { pickSwitch } from "./switching";

export function HistoryView({ hostId, projectId, head, canWrite, onError }: { hostId: string; projectId: string; head: Head; canWrite: boolean; onError(text: string): void }) {
  const { t } = useI18n();
  const read = useHistory(hostId, projectId);
  const [open, setOpen] = useState<number | null>(null);
  const items = read?.value?.items ?? [];
  if (read?.status === "error" && !read.value) return <p className="text-ui text-warn-text">{t("work-modes.error", { message: workModesErrorText(t, read.message, read.code) })}</p>;
  if (!read?.value) return <p className="text-ui text-subtle">{t("work-modes.loading")}</p>;
  if (!items.length) return <p className="text-ui text-subtle">{t("work-modes.history.empty")}</p>;
  return (
    <div className="flex flex-col" data-work-mode-history="">
      <ul className="flex flex-col">
        {items.map((r, i) => (
          <HistoryRow
            key={r.revision}
            hostId={hostId}
            projectId={projectId}
            head={head}
            receipt={r}
            previous={items[i + 1]}
            saves={items}
            open={open === r.revision}
            onToggle={() => setOpen(open === r.revision ? null : r.revision)}
            canWrite={canWrite}
            onError={onError}
          />
        ))}
      </ul>
      {read.value.nextBefore !== null && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => void loadHistory(hostId, projectId, true)}>{t("work-modes.history.more")}</Button>
      )}
    </div>
  );
}

/** What a receipt did, from `active` before and after: changed = a switch (or off); unchanged = a save. */
const kindOf = (r: Receipt, previous: Receipt | undefined): "save" | "activate" | "disable" =>
  r.active === (previous?.active ?? null) ? "save" : r.active === null ? "disable" : "activate";

function HistoryRow({ hostId, projectId, head, receipt: r, previous, saves, open, onToggle, canWrite, onError }: {
  hostId: string; projectId: string; head: Head; receipt: Receipt; previous: Receipt | undefined; saves: readonly Receipt[]; open: boolean; onToggle(): void; canWrite: boolean; onError(text: string): void;
}) {
  const { t, locale } = useI18n();
  // The version's own command says what it was (immutable, read once); until it arrives, from `active` before and after.
  const detail = useDetail(hostId, projectId, r.revision);
  const read = detail?.value?.command ?? null;
  const kind: ChangeKind = read ? changeKind(read) : detail?.status === "ok" ? (detail.value.unread.some((p) => p.startsWith("command.change.save")) ? "save" : "unknown") : kindOf(r, previous);
  const policy = savedPolicy(detail?.value?.command ?? null);
  const unread = (detail?.value?.unread.length ?? 0) > 0;
  const title = kind === "unknown" ? t("work-modes.history.unknown") : kind === "disable" ? t("work-modes.history.disable")
    : kind === "activate" ? t("work-modes.history.activate", { version: r.active! })
    : policy ? t("work-modes.history.save", { name: policy.name }) : detail?.status === "ok" || detail?.status === "error" ? t("work-modes.history.saveUnread") : t("work-modes.loading");
  const inUse = kind === "save" && head.active === r.revision;
  return (
    <li className="border-b border-border" data-work-mode-receipt={r.revision} data-kind={kind}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full min-w-0 items-center gap-3 px-1 py-2 text-left hover:bg-hover">
        <span className="w-14 shrink-0 font-mono text-meta text-muted">#{r.revision}</span>
        <span className="min-w-0 flex-1 truncate text-ui">{title}</span>
        {inUse && <Tag tone="ok">{t("work-modes.history.inUse")}</Tag>}
        {unread && <Tag tone="attention" data-tip={t("work-modes.rules.unread", { paths: detail!.value!.unread.slice(0, 3).join(", ") })}>!</Tag>}
        <span className="shrink-0 text-meta text-muted">{r.actor === "owner" ? t("work-modes.actor.owner") : <Who id={r.actor} name={null} hostId={hostId} />}</span>
        <span className="w-24 shrink-0 text-right text-meta text-muted">{whenText(r.at, locale)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-1 pb-3 pl-[4.25rem]">
          <span className="font-mono text-caption text-subtle">{t("work-modes.history.actionId", { id: r.actionId })}</span>
          {kind === "save" && policy && <SaveDetail hostId={hostId} projectId={projectId} head={head} revision={r.revision} policy={policy} unread={unread} saves={saves} canWrite={canWrite} onError={onError} />}
        </div>
      )}
    </li>
  );
}

function SaveDetail({ hostId, projectId, head, revision, policy, unread, saves, canWrite, onError }: {
  hostId: string; projectId: string; head: Head; revision: number; policy: Policy; unread: boolean; saves: readonly Receipt[]; canWrite: boolean; onError(text: string): void;
}) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const others = saves.filter((s, i) => s.revision !== revision && s.active === (saves[i + 1]?.active ?? null));
  const [against, setAgainst] = useState<number | null>(head.active !== null && head.active !== revision ? head.active : (others[0]?.revision ?? null));
  const base = useDetail(hostId, projectId, against);
  const basePolicy = savedPolicy(base?.value?.command ?? null);
  // Like any switch: its effect is computed first in the confirmation at the top of the page, then a second click.
  const restore = () => {
    void pickSwitch(hostId, projectId, { kind: "enable", version: revision, name: policy.name });
    // The page's own window (a desk draws it in another one).
    doc.defaultView?.requestAnimationFrame(() => doc.querySelector("[data-work-mode-confirm]")?.scrollIntoView?.({ block: "nearest" }));
  };
  return (
    <div className="flex flex-col gap-3" data-work-mode-save-detail="">
      <div className="flex flex-wrap items-center gap-2">
        {others.length > 0 && (
          <>
            <span className="text-meta text-muted">{t("work-modes.history.compareTo")}</span>
            <Select
              size="sm"
              value={against === null ? "" : String(against)}
              label={t("work-modes.history.compareTo")}
              options={others.map((s) => ({ value: String(s.revision), label: `#${s.revision}${s.revision === head.active ? ` · ${t("work-modes.switch.inUse")}` : ""}` }))}
              onChange={(v) => setAgainst(Number(v))}
            />
          </>
        )}
        <span className="flex-1" />
        {head.active !== revision && canWrite && !unread && (
          <Button size="sm" onClick={restore} title={t("work-modes.history.restoreInfo")} data-work-mode-restore={revision}>{t("work-modes.history.restore")}</Button>
        )}
      </div>
      {against === null ? <p className="text-meta text-muted">{t("work-modes.diff.noActive")}</p>
        : !basePolicy ? <p className="text-meta text-subtle">{t("work-modes.loading")}</p>
        : <DiffView before={basePolicy} after={policy} hostId={hostId} beforeVersion={against} />}
    </div>
  );
}

function DiffView({ before, after, hostId, beforeVersion }: { before: Policy; after: Policy; hostId: string; beforeVersion: number }) {
  const { t } = useI18n();
  const d = diffPolicies(before, after);
  const names = (rules: readonly Rule[]) => rules.map((r) => r.name).join(" · ");
  return (
    <div className="flex flex-col gap-1.5 text-ui" data-work-mode-diff="">
      <div className="text-meta font-semibold text-muted">{t("work-modes.diff.title", { version: beforeVersion })}</div>
      {emptyDiff(d) && <p className="text-subtle">{t("work-modes.diff.none")}</p>}
      {d.renamed && <p>{t("work-modes.diff.renamed", d.renamed)}</p>}
      {d.added.length > 0 && <p className="text-ok-text">{t("work-modes.diff.added", { list: names(d.added) })}</p>}
      {d.removed.length > 0 && <p className="text-danger-text">{t("work-modes.diff.removed", { list: names(d.removed) })}</p>}
      {d.changed.length > 0 && <p className="text-warn-text">{t("work-modes.diff.changed", { list: names(d.changed.map((c) => c.after)) })}</p>}
      {d.nodes.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-muted">{t("work-modes.diff.nodes")}</span>
          {d.nodes.map((n) => (
            <span key={n.subject === "director" ? "director" : n.subject.session} className="inline-flex items-center gap-1">
              <SubjectName subject={n.subject} hostId={hostId} />
              <span className="text-meta">{n.before ? t(NODE_STATE_KEY[n.before]) : t("work-modes.diff.nodeNone")} → {n.after ? t(NODE_STATE_KEY[n.after]) : t("work-modes.diff.nodeNone")}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
