import type { ClaudeMode } from "@cutex-desktop/cutex-client/permissions";
import { useI18n, type MessageKey } from "../i18n";
import type { FirstChatSession } from "../lib/firstChatSession";

const claudeModeMessages = {
  default: "composer.claudeMode.default",
  acceptEdits: "composer.claudeMode.acceptEdits",
  plan: "composer.claudeMode.plan",
  auto: "composer.claudeMode.auto",
  bypassPermissions: "composer.claudeMode.bypassPermissions",
} satisfies Record<ClaudeMode, MessageKey>;

export function FirstChatHints({ session, profile, model, sandbox, approval, extraRoots, claudeMode, onOpen }: {
  session: FirstChatSession;
  profile: string | null;
  model: string | null | undefined;
  sandbox?: string;
  approval?: unknown;
  extraRoots: boolean;
  claudeMode: ClaudeMode | null;
  onOpen: (target: "model" | "permissions") => void;
}) {
  const { t } = useI18n();
  // An adapter fallback or live permission change must not leave a misleading
  // claim that the only writable location is the temporary folder.
  const permission = session.permissionFallback ? t("firstChat.checkPermissions")
    : session.claude ? claudeMode ? t(claudeModeMessages[claudeMode]) : t("firstChat.approval")
    : (sandbox && sandbox !== "workspaceWrite") || (approval && approval !== "on-request") || extraRoots
      ? t("firstChat.checkPermissions")
      : t(session.scratch ? "firstChat.scratch" : "firstChat.workspace");
  const chip = "max-w-full truncate rounded-md bg-surface-2 px-2 py-0.5";
  return <div data-first-chat-hints="" className="flex min-w-0 flex-wrap items-center gap-1.5 px-1 pt-1 text-meta text-subtle">
    <span className={chip} title={profile || session.profile}>{profile || session.profile}</span>
    <button type="button" className={`${chip} hover:text-foreground`} title={t("composer.modelTitle")}
      onClick={() => onOpen("model")}>{model || session.model}</button>
    <button type="button" className={`${chip} hover:text-foreground`} title={t("composer.permissionTitle")}
      onClick={() => onOpen("permissions")}>{permission}</button>
  </div>;
}
