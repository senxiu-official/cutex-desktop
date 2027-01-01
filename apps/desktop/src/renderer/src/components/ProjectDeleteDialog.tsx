// 永久删除项目 (cutex project-permanent-delete-v1, owner 2026-12-09): one dialog, written for someone who knows nothing
// about cutex (memory feedback-explain-lifecycle-actions). Preview first, in three parts — 会删除 (only what cutex
// keeps), 不会删除 (the folders, with copy / open and 「如需清理，可以手动删除这个文件夹」), 项目编号 (reserved; a new project
// of the same name gets another id) — and, while anything blocks it, the blockers above them, each in plain words with
// the remediation buttons cutex offers (the Profile-delete card's row shape: settings ListRow, per-row error). One
// confirmation: 永久删除, which says what is missing while blocked (ReasonButton). An interrupted delete continues only
// with its own request (继续删除). Unknown kinds, codes and actions show their code. State: lib/projectDelete.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { DELETE_KINDS, emptyKind, runnableAction, type ProjectDeleteBlocker, type ProjectDeleteFailure, type ProjectDeleteInventory, type ProjectRetainedPath } from "../../../shared/projectDelete";
import { useI18n, type MessageKey } from "../i18n";
import { closeProjectDelete, confirmProjectDelete, loadProjectDeletePreview, runProjectDeleteAction, useProjectDelete } from "../lib/projectDelete";
import { useTrackOverlay } from "../lib/openOverlays";
import { isHTMLElement } from "../lib/ownerWindow";
import { useOwnerDocument } from "../lib/ownerContext";
import { hostLabel } from "../lib/stopIdle";
import { codeText, knownOr, messageWithCode } from "../lib/unknownCode";
import { hostApi } from "../store";
import { btn, btnShape } from "./Button";
import { MiddlePath } from "./MiddlePath";
import { ReasonButton } from "./ReasonButton";
import { ListRow } from "./settings/Form";
import { Tag } from "./Tag";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";
import { dialogNative } from "../lib/dialogShell";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Bytes as 1.2 MiB (locale digits). */
function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const index = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: index ? 1 : 0 }).format(bytes / 1024 ** index)} ${units[index]}`;
}

/** A failure on one line: cutex's words when it sent some, always with the code (the owner debugs with it). */
const failureText = (t: T, failure: ProjectDeleteFailure) => messageWithCode(t, failure.message, failure.code);

/** The contract's order, then kinds this app has no words for (as sent). */
function orderedKinds(deletes: ProjectDeleteInventory[]): ProjectDeleteInventory[] {
  const rank = (kind: string) => {
    const i = (DELETE_KINDS as readonly string[]).indexOf(kind);
    return i < 0 ? DELETE_KINDS.length : i;
  };
  return [...deletes].sort((a, b) => rank(a.kind) - rank(b.kind));
}

function Section({ title, hint, tone = "neutral", testId, children }: { title: string; hint?: ReactNode; tone?: "neutral" | "danger" | "ok"; testId: string; children?: ReactNode }) {
  const mark = tone === "danger" ? "text-danger" : tone === "ok" ? "text-ok" : "text-muted";
  return (
    <section className="mt-4 first:mt-0" data-testid={testId}>
      <h3 className={`flex items-center gap-1.5 text-ui font-semibold ${mark}`}>{title}</h3>
      {hint && <p className="mt-0.5 text-meta text-muted">{hint}</p>}
      {children}
    </section>
  );
}

function DeleteList({ deletes }: { deletes: ProjectDeleteInventory[] }) {
  const { t, locale } = useI18n();
  const listed = orderedKinds(deletes);
  const shown = listed.filter((d) => d.kind === "project_record" || !emptyKind(d));
  const empty = listed.filter((d) => d.kind !== "project_record" && emptyKind(d));
  return (
    <>
      <ul className="mt-2 space-y-1 text-ui" data-testid="project-delete-deletes">
        {shown.map((d) => (
          <li key={d.kind} className="flex items-baseline gap-2" data-kind={d.kind}>
            <Icon name="delete" size="xs" className="shrink-0 translate-y-0.5 text-danger" />
            <span className="min-w-0 flex-1">{knownOr(t, "projectDelete.kind", d.kind, "projectDelete.kind.other", { n: d.count })}</span>
            {d.bytes !== null && d.bytes > 0 && <span className="shrink-0 text-meta text-subtle tabular-nums">{formatBytes(d.bytes, locale)}</span>}
          </li>
        ))}
      </ul>
      {empty.length > 0 && (
        <p className="mt-1.5 text-meta text-subtle" data-testid="project-delete-empty">
          {t("projectDelete.empty", { list: empty.map((d) => knownOr(t, "projectDelete.kindName", d.kind, "projectDelete.kindName.other")).join(t("projectDelete.listSep")) })}
        </p>
      )}
    </>
  );
}

function PathRow({ path, hostId }: { path: ProjectRetainedPath; hostId: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <li className="rounded-inner border border-border bg-background px-2.5 py-1.5" data-testid="project-delete-path" data-kind={path.kind}>
      <div className="flex items-center gap-2">
        <Icon name="folder" size="xs" className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate text-meta text-muted">{knownOr(t, "projectDelete.path", path.kind, "projectDelete.path.other")}</span>
        <button
          type="button"
          className={btn({ variant: "ghost", size: "sm" })}
          data-testid="project-delete-copy"
          onClick={() => void navigator.clipboard.writeText(path.path).then(() => setCopied(true))}
        >
          <Icon name={copied ? "checked" : "copy"} size="xs" />
          {copied ? t("projectDelete.copied") : t("projectDelete.copyPath")}
        </button>
        {/* cutex lists only paths on its own machine: openable when that machine is this one. */}
        {hostId === LOCAL_HOST_ID && (
          <button type="button" className={btn({ variant: "ghost", size: "sm", icon: true })} data-tip={t("projectDelete.reveal")} aria-label={t("projectDelete.reveal")} onClick={() => void hostApi(hostId).revealPath(path.path)}>
            <Icon name="folderOpen" size="xs" />
          </button>
        )}
      </div>
      <MiddlePath path={path.path} className="mt-0.5 block font-mono text-meta text-foreground" />
    </li>
  );
}

function PathList({ paths, hostId }: { paths: ProjectRetainedPath[]; hostId: string }) {
  const { t } = useI18n();
  if (paths.length === 0) return <p className="mt-2 text-meta text-subtle">{t("projectDelete.keepsNone")}</p>;
  return (
    <ul className="mt-2 space-y-1.5" data-testid="project-delete-paths">
      {paths.map((p) => (
        <PathRow key={`${p.kind}\n${p.path}`} path={p} hostId={hostId} />
      ))}
    </ul>
  );
}

/** One blocker: who, why in plain words, and cutex's remediations as buttons (or 「需要手动处理」). */
function BlockerRow({ blocker, index, projectId }: { blocker: ProjectDeleteBlocker; index: number; projectId: string }) {
  const { t } = useI18n();
  const acting = useProjectDelete((s) => s.acting);
  const error = useProjectDelete((s) => s.rowErrors[index]);
  const deleting = useProjectDelete((s) => s.phase === "deleting");
  const name = blocker.target.name || blocker.target.id;
  const runnable = blocker.actions.map((a, i) => ({ a, i })).filter(({ a }) => runnableAction(a, projectId));
  const manual = blocker.actions.filter((a) => !runnableAction(a, projectId));
  return (
    <ListRow
      leading={<Icon name="warning" size="sm" className="shrink-0 text-warn-text" />}
      title={
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{name}</span>
          <Tag>{knownOr(t, "projectDelete.target", blocker.target.kind, "projectDelete.target.other")}</Tag>
        </span>
      }
      actions={
        runnable.length > 0 ? (
          runnable.map(({ a, i }) => {
            const busy = acting === `${index}:${i}`;
            return (
              <button
                key={i}
                type="button"
                disabled={acting !== null || deleting}
                className={btn({ size: "sm", variant: a.code === "resume_delete" ? "primary" : "secondary" })}
                data-testid="project-delete-action"
                data-action={a.code}
                onClick={() => void runProjectDeleteAction(index, i)}
              >
                {busy && <Icon name="loading" size="xs" className="animate-spin" />}
                {knownOr(t, "projectDelete.action", a.code, "projectDelete.action.other")}
              </button>
            );
          })
        ) : (
          <Tag tone="attention">{t("projectDelete.manual")}</Tag>
        )
      }
      below={
        <div className="mt-0.5 pl-7">
          <p className="text-meta text-muted" data-testid="project-delete-reason" data-code={blocker.code}>
            {knownOr(t, "projectDelete.blocker", blocker.code, "projectDelete.blocker.other", { name })}
          </p>
          {/* An action this app does not run (another path, a newer code): named with its code for the owner. */}
          {manual.length > 0 && <p className="text-caption text-subtle">{manual.map((a) => `${codeText(a.code)} ${a.method} ${a.path}`).join(" · ")}</p>}
          {error && <p className="mt-0.5 text-meta text-danger" data-testid="project-delete-row-error">{t("projectDelete.actionFailed", { error: failureText(t, error) })}</p>}
        </div>
      }
    />
  );
}

/** Above the preview: why the last delete did not finish, and how it goes on. */
function FailureNote({ failure, canContinue }: { failure: ProjectDeleteFailure; canContinue: boolean }) {
  const { t } = useI18n();
  const words =
    failure.code === "project_delete_in_progress"
      ? t("projectDelete.inProgress")
      : failure.code === "project_delete_retry_required"
        ? t("projectDelete.retryRequired")
        : canContinue
          ? t("projectDelete.uncertain")
          : t("projectDelete.failed", { error: failure.message || failure.code });
  return (
    <div role="alert" className={`mb-3 rounded-inner border px-3 py-2 text-meta ${canContinue ? "border-warn/40 bg-warn/10" : "border-danger/40 bg-danger/5 text-danger"}`} data-testid="project-delete-failure" data-code={failure.code}>
      <p>{words}</p>
      <p className="mt-0.5 font-mono text-caption text-subtle">
        {t("projectDelete.code", { code: failure.code })}
        {failure.step ? ` · ${failure.step}` : ""}
      </p>
    </div>
  );
}

export function ProjectDeleteDialog() {
  const open = useProjectDelete((s) => s.target !== null);
  return open ? <OpenProjectDeleteDialog /> : null;
}

function OpenProjectDeleteDialog() {
  const doc = useOwnerDocument();
  const { t } = useI18n();
  const s = useProjectDelete();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useTrackOverlay(true);
  useEffect(() => {
    const previous = doc.activeElement;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      if (isHTMLElement(previous) && previous.isConnected) previous.focus();
    };
  }, []);
  const target = s.target!;
  const preview = s.preview;
  const deleting = s.phase === "deleting";
  const done = s.phase === "done";
  const blockers = preview?.blockers ?? [];
  // A kept request (an uncertain or started delete) may only be continued, blockers or not.
  const continuing = s.request !== null && s.failure !== null;
  const reason = !preview || continuing ? null : blockers.length > 0 ? t("projectDelete.confirmBlocked") : null;
  const retained = s.receipt?.retainedPaths ?? preview?.retainedPaths ?? [];
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={title}
      data-testid="project-delete-dialog"
      data-phase={s.phase}
      onCancel={(event) => {
        event.preventDefault();
        closeProjectDelete();
      }}
      className={dialogNative({ width: "lg", scroll: false, className: "flex flex-col overflow-hidden p-0" })}
    >
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Icon name={done ? "ok" : "delete"} size="sm" className={done ? "text-ok" : "text-danger"} />
        <h2 id={title} className="min-w-0 flex-1 truncate text-title">
          {/* The project with its icon (docs/ui/identity.md), from the snapshot taken when the dialog opened; the
              action icon before the title (delete / done) stays its own. */}
          {tNodes(t, done ? "projectDelete.doneTitle" : "projectDelete.title", { name: <EntityMention entity={{ kind: "project", id: target.projectId, hostId: target.hostId, badge: target.badge ?? target.name.slice(0, 1), color: target.color ?? "gray" }}>{target.name}</EntityMention> })}
        </h2>
        <span className="shrink-0 text-meta text-subtle">{t("projectDelete.pathHost", { host: hostLabel(target.hostId) })}</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4" data-testid="project-delete-body">
        {s.phase === "loading" && (
          <p className="flex items-center gap-2 text-muted" role="status">
            <Icon name="loading" size="sm" className="animate-spin" />
            {t("projectDelete.loading")}
          </p>
        )}
        {s.phase === "error" && s.loadError && (
          <div role="alert" data-testid="project-delete-load-error">
            <p className="text-danger">{t("projectDelete.previewFailed", { error: failureText(t, s.loadError) })}</p>
            <button type="button" className={`${btn({ size: "sm" })} mt-2`} onClick={() => void loadProjectDeletePreview()}>
              <Icon name="retry" size="xs" />
              {t("projectDelete.retry")}
            </button>
          </div>
        )}
        {done && (
          <div data-testid="project-delete-done">
            {s.gone ? (
              <p>{t("projectDelete.gone")}</p>
            ) : (
              <>
                <p>{retained.length > 0 ? t("projectDelete.doneText") : t("projectDelete.doneNoPaths")}</p>
                {retained.length > 0 && <PathList paths={retained} hostId={target.hostId} />}
              </>
            )}
          </div>
        )}
        {preview && (s.phase === "review" || deleting) && (
          <>
            {s.failure && <FailureNote failure={s.failure} canContinue={continuing} />}
            {s.stale && (
              <p role="status" className="mb-3 rounded-inner border border-border bg-surface-2 px-3 py-2 text-meta" data-testid="project-delete-stale">
                {t("projectDelete.stale")}
              </p>
            )}
            {blockers.length > 0 && !continuing && (
              <section className="mb-4 rounded-card border border-warn/40 bg-warn/5 px-4 py-2" data-testid="project-delete-blockers">
                <h3 className="text-ui font-semibold">{t("projectDelete.blocked", { n: blockers.length })}</h3>
                <p className="text-meta text-muted">{t("projectDelete.blockedHint")}</p>
                <div className="mt-1">
                  {blockers.map((b, i) => (
                    <BlockerRow key={`${b.code}\n${b.target.kind}\n${b.target.id}\n${i}`} blocker={b} index={i} projectId={target.projectId} />
                  ))}
                </div>
                <button type="button" className={`${btn({ variant: "ghost", size: "sm" })} mt-1`} disabled={s.acting !== null || deleting} onClick={() => void loadProjectDeletePreview()}>
                  <Icon name="refresh" size="xs" />
                  {t("projectDelete.recheck")}
                </button>
              </section>
            )}
            <Section title={t("projectDelete.deletes")} hint={t("projectDelete.deletesHint")} tone="danger" testId="project-delete-section-deletes">
              <DeleteList deletes={preview.deletes} />
            </Section>
            <Section title={t("projectDelete.keeps")} hint={t("projectDelete.keepsHint")} tone="ok" testId="project-delete-section-keeps">
              <PathList paths={preview.retainedPaths} hostId={target.hostId} />
            </Section>
            <Section title={t("projectDelete.idTitle")} testId="project-delete-section-id">
              <p className="mt-1 text-meta text-muted">{t("projectDelete.idText", { id: preview.projectId })}</p>
            </Section>
          </>
        )}
      </div>
      <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
        {done ? (
          <button type="button" className={btn({ variant: "primary" })} onClick={closeProjectDelete} data-testid="project-delete-close">
            {t("projectDelete.close")}
          </button>
        ) : (
          <>
            <button type="button" className={btn({ variant: "ghost" })} disabled={deleting || s.acting !== null} onClick={closeProjectDelete} data-testid="project-delete-cancel">
              {t("projectDelete.cancel")}
            </button>
            {preview && (
              <ReasonButton
                reason={reason}
                disabled={deleting || s.acting !== null}
                className={`${btnShape()} press-solid bg-danger-solid text-white hover:brightness-95 aria-disabled:cursor-not-allowed`}
                data-testid="project-delete-confirm"
                onClick={() => void confirmProjectDelete()}
              >
                {deleting && <Icon name="loading" size="xs" className="animate-spin" />}
                {deleting ? t("projectDelete.deleting") : continuing ? t("projectDelete.continue") : t("projectDelete.confirm")}
              </ReasonButton>
            )}
          </>
        )}
      </footer>
    </dialog>,
    doc.body,
  );
}
