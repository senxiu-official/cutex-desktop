// 项目目录 row of the project settings: shows the root; 修改 opens an inline editor (type / paste,
// or 选择… = the folder picker of the project's host, remote ones over the daemon). Replacing or
// clearing an existing root applies at once and offers 撤销 (lib/undoToast: the previous root again; owner
// 2026-12-05; the row's agents="next" effect marker: members pick up the new folder at their next start). cutex's
// refusals show as words under the field.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useTimedLabel } from "../../lib/actionProgress";
import { shortenHome } from "../../lib/workspace";
import { pickDirectory, useFolderPickBlocked } from "../../lib/remoteMode";
import { nextWorkspaceRoot, rootConfirmKind, workspaceRootFailure } from "../../lib/projectRoot";
import { offerUndo } from "../../lib/undoToast";
import { Button, TextInput } from "../../components/settings/Form";

/** `apply`: the CAS'd `set_workspace_root` mutation; throws cutex's refusal. */
export function ProjectRootEditor({ hostId, current, remote, apply }: { hostId: string; current: string | null; remote: boolean; apply(root: string | null): Promise<void> }) {
  const { t } = useI18n();
  const pickBlocked = useFolderPickBlocked();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const submitting = useRef(false);
  const [since, setSince] = useState<number>();
  const busy = since !== undefined;
  const saving = useTimedLabel(since, t("info.saving"), t);
  const [error, setError] = useState<string | null>(null);
  // 撤销 runs after the change re-rendered this row: the latest `apply` (its CAS revision), not the one of the click.
  const applyNow = useRef(apply);
  useEffect(() => {
    applyNow.current = apply;
  });

  const open = () => {
    setValue(current ?? "");
    setError(null);
    setEditing(true);
  };
  const submit = async (input: string) => {
    if (submitting.current) return;
    const next = nextWorkspaceRoot(input);
    // A project always has a folder (owner 2026-12-09): no clearing; change it to another one instead.
    if (!next) return;
    const kind = rootConfirmKind(current, next);
    if (kind === "same") return setEditing(false);
    const previous = current;
    submitting.current = true;
    setSince(Date.now());
    setError(null);
    try {
      await apply(next);
      setEditing(false);
      if (kind === "change" || kind === "clear") offerUndo(`${t(next ? "undoToast.rootChanged" : "undoToast.rootCleared")} · ${t("projects.root.oldFolderHint")}`, () => applyNow.current(previous));
    } catch (e) {
      setError(workspaceRootFailure(t, e));
    } finally {
      submitting.current = false;
      setSince(undefined);
    }
  };

  if (!editing) {
    return (
      <>
        <span className="max-w-72 truncate font-mono text-xs text-muted" title={current ?? undefined}>
          {current ? shortenHome(current) : t("projects.noDirectory")}
        </span>
        <Button onClick={open}>
          <Icon name="folderOpen" className="mr-1 inline" />
          {t("projects.change")}
        </Button>
      </>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <TextInput
          width="w-72"
          mono
          autoFocus
          value={value}
          onChange={setValue}
          disabled={busy}
          placeholder={remote ? "/home/me/project" : "D:\\path\\to\\project"}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit(value);
            } else if (e.key === "Escape") setEditing(false);
          }}
        />
        <Button
          disabled={busy || pickBlocked}
          title={pickBlocked ? t("remote.noDirBrowse") : undefined}
          onClick={() =>
            void pickDirectory(value.trim() || current || undefined, hostId).then((picked) => {
              if (picked) setValue(picked);
            })
          }
        >
          <Icon name="folderOpen" className="mr-1 inline" />
          {t("agent-config.newAgent.pickFolder")}
        </Button>
        <Button disabled={busy} onClick={() => setEditing(false)}>
          {t("dialog.cancel")}
        </Button>
        <Button primary disabled={busy || !nextWorkspaceRoot(value) || rootConfirmKind(current, nextWorkspaceRoot(value)) === "same"} onClick={() => void submit(value)}>
          {saving ?? t("projects.root.apply")}
        </Button>
      </div>
      {error && <p className="max-w-[36rem] text-xs text-danger">{error}</p>}
    </div>
  );
}
