// 改动 card (workspace.changes): the git status list of the selected agent's workspace. A file opens
// its diff in the diff card (diff.view, key git:<path>); ↗ previews the file. Untracked files are a group of their
// own under the tracked changes: listed when few, summarised by folder when many (./changeGroups.ts).
import { useMemo, useState } from "react";
import { openModifiers } from "../../lib/openModifiers";
import { useI18n } from "../../i18n";
import { DIFF_COMPONENT } from "../../lib/sideKinds";
import { openGitDiff, openPath } from "../../lib/sideOpen";
import { useSelectedWorkspace } from "../../lib/workspaceView";
import type { SideBodyProps } from "../slots";
import { useCurrentField, useFileMenu } from "./shared";
import { ReadIssueLine } from "../../components/ReadIssueLine";
import { Icon } from "@cutex-desktop/ui-icons";
import type { GitFileStatus } from "../../../../shared/ipc";
import { FILE_PAGE, splitChanges, UNTRACKED_FLAT, untrackedLevel } from "./changeGroups";

const STATUS_LETTER: Record<string, string> = { modified: "M", added: "A", deleted: "D", renamed: "R", copied: "C", typechange: "T", conflicted: "!", untracked: "U" };

type Menu = ReturnType<typeof useFileMenu>;

function FileRow({ f, current, menu, depth = 0 }: { f: GitFileStatus; current: string | null; menu: Menu; depth?: number }) {
  const { t } = useI18n();
  return (
    <div data-change-file={f.path} onContextMenu={menu(f.path, { changed: true })} style={depth ? { paddingLeft: `${0.75 + depth * 0.75}rem` } : undefined} className={`group flex items-center gap-2 px-3 py-[3px] text-ui/[inherit] hover:bg-surface-2 ${current === f.path ? "bg-surface-2" : ""}`}>
      <span className="w-3 text-center font-mono text-caption/[inherit] text-subtle">{STATUS_LETTER[f.status]}</span>
      <button onClick={() => void openGitDiff(f.path, f.staged)} className="min-w-0 flex-1 truncate text-left" title={f.path}>
        {f.path.split("/").pop()} {depth === 0 && <span className="text-xs text-subtle">{f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : ""}</span>}
      </button>
      {f.staged && <span className="text-caption/[inherit] text-subtle">{t("workspace.staged")}</span>}
      <span className="text-xs text-ok-text">{f.added ? `+${f.added}` : ""}</span>
      <span className="text-xs text-danger">{f.deleted ? `−${f.deleted}` : ""}</span>
      {f.status !== "deleted" && (
        <button onClick={(e) => void openPath(f.path, null, "browse", openModifiers(e))} onAuxClick={(e) => e.button === 1 && void openPath(f.path, null, "browse", openModifiers(e))} title={t("workspace.open")} className="hidden text-xs text-subtle hover:text-foreground group-hover:inline">
          <Icon name="openExternal" size="xs" inline />
        </button>
      )}
    </div>
  );
}

/** A page of file rows, then 「再显示 N 个（共 M 个）」. */
function FilePage({ files, current, menu, depth = 0 }: { files: readonly GitFileStatus[]; current: string | null; menu: Menu; depth?: number }) {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState(FILE_PAGE);
  return (
    <>
      {files.slice(0, shown).map((f) => <FileRow key={`${f.path}:${f.staged}`} f={f} current={current} menu={menu} depth={depth} />)}
      {files.length > shown && (
        <button data-change-more="" onClick={() => setShown(shown + FILE_PAGE)} style={{ paddingLeft: `${1.75 + depth * 0.75}rem` }} className="press w-full py-[3px] pr-3 text-left text-xs text-accent hover:underline">
          {t("workspace.showMore", { n: Math.min(FILE_PAGE, files.length - shown).toLocaleString(locale), total: files.length.toLocaleString(locale) })}
        </button>
      )}
    </>
  );
}

/** One level of untracked files under `prefix`: folder rows (closed until left-clicked), then this level's files. */
function UntrackedLevelRows({ files, prefix, depth, current, menu }: { files: readonly GitFileStatus[]; prefix: string; depth: number; current: string | null; menu: Menu }) {
  const level = useMemo(() => untrackedLevel(files, prefix), [files, prefix]);
  return (
    <>
      {level.dirs.map((d) => <UntrackedDir key={d.prefix} name={d.name} prefix={d.prefix} files={d.files} depth={depth} current={current} menu={menu} />)}
      <FilePage files={level.files} current={current} menu={menu} depth={depth} />
    </>
  );
}

function UntrackedDir({ name, prefix, files, depth, current, menu }: { name: string; prefix: string; files: GitFileStatus[]; depth: number; current: string | null; menu: Menu }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button data-change-dir={prefix} aria-expanded={open} onClick={() => setOpen(!open)} onContextMenu={menu(prefix.slice(0, -1), { isDir: true })} style={{ paddingLeft: `${0.75 + depth * 0.75}rem` }} className="press flex w-full items-center gap-2 py-[3px] pr-3 text-left text-ui/[inherit] hover:bg-surface-2" title={prefix}>
        <Icon name={open ? "expand" : "collapsed"} size="xs" className="w-3 shrink-0 text-subtle" />
        <span className="min-w-0 flex-1 truncate">{name}/</span>
        <span className="shrink-0 text-xs text-subtle tabular-nums">{t("workspace.dirFiles", { n: files.length.toLocaleString(locale) })}</span>
      </button>
      {open && <UntrackedLevelRows files={files} prefix={prefix} depth={depth + 1} current={current} menu={menu} />}
    </>
  );
}

/** 未跟踪 N: a foldable group; few files listed flat (open), many summarised by folder (closed at first). */
function UntrackedGroup({ files, current, menu }: { files: GitFileStatus[]; current: string | null; menu: Menu }) {
  const { t, locale } = useI18n();
  const flat = files.length <= UNTRACKED_FLAT;
  const [open, setOpen] = useState(flat);
  return (
    <div data-change-untracked={flat ? "flat" : "folders"} className="mt-1 border-t border-border/60 pt-1">
      <button aria-expanded={open} onClick={() => setOpen(!open)} title={t("workspace.untrackedHint")} className="press flex w-full items-center gap-1.5 px-3 py-[3px] text-left text-xs font-medium text-muted hover:text-foreground">
        <Icon name={open ? "expand" : "collapsed"} size="xs" className="text-subtle" />
        {t("workspace.untracked")}
        <span className="font-normal text-subtle tabular-nums">{files.length.toLocaleString(locale)}</span>
      </button>
      {open && (flat ? <FilePage files={files} current={current} menu={menu} /> : <UntrackedLevelRows files={files} prefix="" depth={0} current={current} menu={menu} />)}
    </div>
  );
}

export function ChangesBody(_props: SideBodyProps<null>) {
  const { t } = useI18n();
  const { scope, git, gitIssue, reloadGit } = useSelectedWorkspace();
  const menu = useFileMenu(scope);
  const current = useCurrentField(DIFF_COMPONENT, "path");
  const split = useMemo(() => splitChanges(git?.files ?? []), [git]);
  // A failed git status read: a plain line with 重新加载 (transient ones retry by themselves); the last list stays.
  const issue = gitIssue && <ReadIssueLine className="border-b border-border/60 px-3 py-1.5" issue={gitIssue} retryingText={t("workspace.changes.retrying")} failedText={t("workspace.changes.failed")} onReload={reloadGit} />;
  if (!scope) return <p className="p-3 text-xs text-subtle">{t("workspace.noScope")}</p>;
  if (!git) return issue || <p className="p-3 text-xs text-subtle">…</p>;
  if (!git.isRepo) return <p className="p-3 text-xs text-subtle">{t("workspace.notRepo")}</p>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {issue}
      <div className="border-b border-border/60 px-3 py-2 text-xs text-muted">
        ⎇ {git.branch ?? "HEAD"}
        {git.ahead ? ` ↑${git.ahead}` : ""}
        {git.behind ? ` ↓${git.behind}` : ""}
        {git.head && <div className="truncate text-subtle">{git.head.sha.slice(0, 7)} {git.head.subject}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {git.files.length === 0 && <p className="px-3 py-2 text-xs text-subtle">{t("workspace.clean")}</p>}
        <FilePage files={split.tracked} current={current} menu={menu} />
        {split.untracked.length > 0 && <UntrackedGroup key={split.untracked.length > UNTRACKED_FLAT ? "folders" : "flat"} files={split.untracked} current={current} menu={menu} />}
      </div>
    </div>
  );
}
