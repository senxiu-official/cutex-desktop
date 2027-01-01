// 运行 on a script's preview (owner 2026-12-07): a split button at the end of the path row for a file the file's host
// runs (lib/scriptRun: Windows .ps1 / .cmd / .bat, Linux / macOS .sh / .bash / .zsh; unknown OS: no button). The first
// click arms (ArmedHint shows the exact line), the second runs it: a new terminal of that host opens in the Shelf and
// the line is typed in (the terminal module's `{ create: true, run }`; the PTY is the daemon's). Never runs by itself.
// ▾: 在 Shelf 中运行 (the same, armed) and 复制运行命令. No terminal capability on the host: no button.
import { useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { ArmedHint } from "../../components/ArmedHint";
import { useI18n } from "../../i18n";
import { ARMED_FACE, useArmed } from "../../lib/armedConfirm";
import { useHostPlatform } from "../../lib/codeBlockActions";
import { openMenuFrom } from "../../lib/contextMenu";
import { openSide } from "../../lib/sideOpen";
import { scriptCommand, TERMINAL_COMPONENT } from "../../lib/scriptRun";
import { scopeKey } from "../../lib/workspace";
import { useModuleHostGate } from "../../lib/hostGatingView";
import type { WorkspaceScope } from "../../../../shared/ipc";
import type { ItemId } from "../types";
import { useApp } from "../../store";

export function ScriptRunButton({ hostId, path, scope }: { hostId: string; path: string; scope: WorkspaceScope | null }) {
  const { t } = useI18n();
  const platform = useHostPlatform(hostId);
  const command = scriptCommand(path, platform);
  const gate = useModuleHostGate("terminal", hostId);
  const hostLabel = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.label) ?? hostId;
  const anchor = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useArmed(command);
  const [copied, setCopied] = useState(false);
  // A terminal needs a workspace binding (its PTY starts there; the line changes to the script's folder) and the host's
  // terminal capability. The terminal module turned off: openSide says so when the run is asked (never silent).
  if (!command || !scope || !gate.ok) return null;
  const run = () => {
    setArmed(false);
    openSide(TERMINAL_COMPONENT as ItemId, { create: true, run: command }, { focus: true, binding: { kind: "workspace", hostId, key: scopeKey(scope) } });
  };
  const click = () => (armed ? run() : setArmed(true));
  const menu = (el: HTMLElement) =>
    openMenuFrom(el, [
      { label: t("workspace.run.inShelf"), icon: <Icon name="play" size="sm" />, onSelect: () => setArmed(true) },
      {
        label: copied ? t("workspace.copied") : t("workspace.run.copyCommand"),
        icon: <Icon name="copy" size="sm" />,
        onSelect: () => {
          void navigator.clipboard.writeText(command);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        },
      },
    ]);
  const face = armed ? ARMED_FACE : "text-subtle hover:bg-hover hover:text-foreground";
  return (
    <span className="inline-flex shrink-0 items-center" data-script-run="">
      <button
        ref={anchor}
        type="button"
        onClick={click}
        className={`inline-flex items-center gap-1 rounded-l px-1.5 py-0.5 ${face}`}
        data-script-run-main=""
        data-tip={armed ? undefined : `${t("workspace.run.tip")}\n${t("workspace.run.info", { host: hostLabel })}`}
        aria-label={armed ? t("workspace.run.armed", { command }) : t("workspace.run.tip")}
      >
        <Icon name="play" size="xs" />
        <span>{t("workspace.run.button")}</span>
      </button>
      <button
        type="button"
        onClick={(event) => menu(event.currentTarget)}
        className="rounded-r px-0.5 py-0.5 text-subtle hover:bg-hover hover:text-foreground"
        data-script-run-menu=""
        aria-label={t("workspace.run.menu")}
        data-tip={t("workspace.run.menu")}
      >
        <Icon name="expand" size="xs" />
      </button>
      {armed && <ArmedHint anchor={anchor} text={t("workspace.run.armed", { command })} />}
    </span>
  );
}
