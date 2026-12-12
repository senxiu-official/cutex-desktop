// 这个项目还没有目录 · 选择目录 (owner 2026-12-09): one line wherever a project without a 项目目录 blocks work — next to
// the project picker of 新建智能体 (both layouts), at the top of the project overview. 选择目录 opens the host's folder
// picker (the local one can also make a new folder) and sets the folder at once; 输入路径 types one instead (a remote
// host without folder browsing starts there). Setting a first folder replaces nothing, so it asks no confirmation.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { folderPickBlockedOn, pickDirectory } from "../lib/remoteMode";
import { projectRootErrorText, setProjectRoot } from "../lib/projectRootAction";

export function ProjectRootPrompt({ hostId, project, remote, openSignal = 0, className = "" }: {
  hostId: string;
  project: ProjectSummary;
  remote: boolean;
  /** Bumped by the form (e.g. a press on the blocked send button): open the picker. */
  openSignal?: number;
  className?: string;
}) {
  const { t } = useI18n();
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const blocked = folderPickBlockedOn(hostId);
  const name = project.presentation.display_name || project.project_id;

  const apply = async (root: string) => {
    if (!root.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await setProjectRoot(hostId, project, root.trim());
      setTyping(false);
    } catch (e) {
      setError(projectRootErrorText(e, t));
      setValue(root);
      setTyping(true);
    } finally {
      setBusy(false);
    }
  };
  const pick = async () => {
    if (blocked) return setTyping(true);
    const dir = await pickDirectory(undefined, hostId);
    if (dir) await apply(dir);
  };
  // The form's 「去设置」 (a press on the blocked button): the picker, or the path field when there is none.
  const first = useRef(openSignal);
  useEffect(() => {
    if (openSignal === first.current) return;
    if (blocked) {
      setTyping(true);
    } else void pick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);

  const link = "press rounded-sm underline underline-offset-2 disabled:opacity-50";
  return (
    <div className={`text-xs ${className}`} data-project-root-prompt={project.project_id}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-warn">
        <span>{t("projects.rootPrompt.missing", { project: name })}</span>
        <button type="button" className={`${link} inline-flex items-center gap-1 font-medium`} disabled={busy} onClick={() => void pick()} data-project-root-pick="">
          <Icon name="folderOpen" />{t("projects.rootPrompt.choose")}
        </button>
        {!typing && !blocked && <button type="button" className={`${link} text-subtle`} disabled={busy} onClick={() => setTyping(true)}>{t("projects.rootPrompt.type")}</button>}
      </p>
      {typing && (
        <form className="mt-1.5 flex min-w-0 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void apply(value); }}>
          <input ref={input} autoFocus value={value} disabled={busy} onChange={(e) => setValue(e.target.value)} aria-label={t("projects.directory")}
            placeholder={t(remote ? "projects.rootPrompt.placeholderRemote" : "projects.rootPrompt.placeholder")}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setTyping(false); } }}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs outline-none focus:border-accent" />
          <button type="submit" disabled={busy || !value.trim()} className="shrink-0 rounded-md bg-accent px-2 py-1 text-xs text-on-accent disabled:opacity-40">{t("projects.rootPrompt.apply")}</button>
          <button type="button" disabled={busy} onClick={() => setTyping(false)} className="shrink-0 rounded-md px-1.5 py-1 text-xs text-subtle hover:bg-surface-2">{t("dialog.cancel")}</button>
        </form>
      )}
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
      <p className="mt-0.5 text-subtle">{t("projects.rootPrompt.why")}</p>
    </div>
  );
}
