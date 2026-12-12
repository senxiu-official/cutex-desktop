// 主机 → 新项目位置 (cutex project-workspace-root, owner 2026-12-06; lib/projectWorkspaceRoot): where new projects go
// on this host. The owner picks a folder with the host's folder picker or restores the default
// (~/.cutex-project-workspaces); others see it read-only. What it does goes in the ⓘ. Hidden on hosts without it.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { folderDialog } from "../../lib/contextMenu";
import { useHostAccess } from "../../lib/hostAccess";
import { paErrorCode } from "../../lib/personalAssistants";
import { withCode } from "../../lib/unknownCode";
import { useProjectWorkspaceRoot } from "../../lib/projectWorkspaceRoot";
import { settingsAnchorId } from "../../lib/settingsNav";
import { Button, ResetButton, Section, SettingRow } from "./Form";
import { MiddlePath } from "../MiddlePath";

/** HTTP 400 refusals with words of their own: a root inside the cutex home; a network location (UNC path, mapped network
 *  drive, network mount; cutex feat/project-root-outside-home). */
const REFUSAL_WORDS = {
  project_workspace_root_inside_cutex_home: "shell.access.projectRoot.insideHome",
  project_workspace_root_network: "shell.access.projectRoot.network",
} as const;

export function ProjectRootSection({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const owner = useHostAccess(hostId).isOwner;
  const { supported, view, error, busy, save } = useProjectWorkspaceRoot(hostId);
  // Nothing to show without a read (an older host, or a connection that may not read it); a failed save keeps the row.
  if (!supported || !view) return null;
  // cutex refusals with words of their own keep the code beside them; anything else is cutex's message as sent.
  const code = error ? paErrorCode(error) : null;
  const words = code && Object.hasOwn(REFUSAL_WORDS, code) ? REFUSAL_WORDS[code as keyof typeof REFUSAL_WORDS] : null;
  const errorText = code && words ? withCode(t, t(words), code) : error ? t("shell.access.projectRoot.saveFailed", { error }) : null;
  const pick = async () => {
    const path = await folderDialog(view.root ?? null, hostId);
    if (path && path !== view.root) await save(path);
  };
  return (
    <Section id={settingsAnchorId("projectRoot")} title={t("shell.access.projectRoot.card")}>
      <SettingRow agents="none" source="host" readOnly={!owner}
        label={t("shell.access.projectRoot.label")}
        info={t("shell.access.projectRoot.help")}
        hint={
          <span data-project-root-hint="">
            {(view.configuredRoot ? t("shell.access.projectRoot.custom") : t("shell.access.projectRoot.default"))}
            {errorText && <span className="block text-danger" role="status" data-project-root-error={code ?? ""}>{errorText}</span>}
          </span>
        }
        reset={<ResetButton title={t("shell.access.projectRoot.reset")} disabled={!view.configuredRoot || busy || !owner} onClick={() => void save(null)} />}
      >
        <div className="flex min-w-0 max-w-full items-center gap-2" data-project-root={view.root ?? ""}>
          {view && (
            <span className="flex min-w-0 items-center gap-1">
              <Icon name="folderOpen" size="xs" className="shrink-0 text-subtle" />
              <MiddlePath path={view.root} className="font-mono text-xs" />
            </span>
          )}
          {owner && <Button disabled={busy} onClick={() => void pick()}>{t("shell.access.projectRoot.change")}</Button>}
        </div>
      </SettingRow>
    </Section>
  );
}
