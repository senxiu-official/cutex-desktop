// Self-update status for the sidebar button (portable installs; see src/main/updater.ts).
import { useEffect, useState } from "react";
import type { UpdateStatus } from "../../../shared/ipc";
import type { MessageKey } from "../i18n";
import { APP_NAME, CORE_NAME } from "../../../shared/brand";
import { CORE_REPO_URL, PROJECT_REPO_URL } from "../../../shared/project";
import { bridge } from "../bridge";
import { MISSING_UPDATE_TOOLS } from "../../../shared/update";

export { updateButtonVisible } from "../../../shared/update";

export function updateErrorHint(t: (key: MessageKey) => string, error?: string): string | undefined {
  return error === MISSING_UPDATE_TOOLS ? t("update.missingTools") : undefined;
}

export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    const update = bridge.update;
    if (!update) return;
    let live = true;
    update.state().then((s) => live && setStatus(s), () => {});
    const off = bridge.on("updateStatus", (s) => setStatus(s));
    return () => {
      live = false;
      off();
    };
  }, []);
  return status;
}

/** The project's public repositories (Settings → 更新与诊断 → 项目); opened in the system browser. */
export { PROJECT_REPO_URL };
export const RELATED_REPO_URLS = [
  { name: APP_NAME, hintKey: "about.repo.desktop", url: PROJECT_REPO_URL },
  { name: CORE_NAME, hintKey: "about.repo.cutex", url: CORE_REPO_URL },
  { name: "cute-codex", hintKey: "about.repo.cuteCodex", url: "https://github.com/senxiu-official/cute-codex" },
] as const;

/** One-line summary of the update on offer (tooltip / settings hint). */
export function updateSummary(t: (key: "update.available" | "update.availableVersion" | "update.offMain" | "update.sourceAhead" | "update.sourceUnknown" | "update.sourceUnknownBranch" | "updater.switchChannel" | ChannelLabelKey, vars?: Record<string, string | number>) => string, latest: NonNullable<UpdateStatus["latest"]>, channel = "main"): string {
  // A release package (binary install) is offered by version, not by commits.
  if (latest.version) return t("update.availableVersion", { version: latest.version });
  if (latest.sourceComparison === "unknown") return channel === "main" && latest.installedReleaseVersion
    ? t("update.sourceUnknown", { version: latest.installedReleaseVersion, subject: latest.subject })
    : t("update.sourceUnknownBranch", { branch: channel, subject: latest.subject });
  if (channel === "main" && latest.sourceComparison === "ahead") return t("update.sourceAhead", { count: latest.count, subject: latest.subject });
  if (latest.switchChannel) return t("updater.switchChannel", { channel: channelLabel(t, channel), subject: latest.subject });
  return latest.offMain ? t("update.offMain", { subject: latest.subject, branch: channel }) : t("update.available", { count: latest.count, subject: latest.subject });
}

type ChannelLabelKey = "updater.channel.main" | "updater.channel.release";

/** 开发版 / 正式版 for the two known channels; any other branch by its name. */
export function channelLabel(t: (key: ChannelLabelKey) => string, channel: string): string {
  return channel === "main" ? t("updater.channel.main") : channel === "release" ? t("updater.channel.release") : channel;
}

/** Settings hint for an install that cannot update itself (UpdateStatus.code). */
export function unsupportedHintKey(code: UpdateStatus["code"]): "updater.unsupported.devRun" | "updater.unsupported.noSource" | "updater.unsupported.releasePackage" | "updater.unsupported.noGit" | "updater.unsupported.remoteUnreachable" | "updater.unsupported.channelMissing" | "updater.unsupported.noRelease" | "updater.unsupported.notPortable" | "updater.unsupported.noReleaseInfo" | "updater.unsupported.other" {
  switch (code) {
    case "notPortable":
      return "updater.unsupported.notPortable";
    case "noReleaseInfo":
      return "updater.unsupported.noReleaseInfo";
    case "noRelease":
      return "updater.unsupported.noRelease";
    case "channelMissing":
      return "updater.unsupported.channelMissing";
    case "devRun":
      return "updater.unsupported.devRun";
    case "noSource":
      return "updater.unsupported.noSource";
    case "releasePackage":
      return "updater.unsupported.releasePackage";
    case "noGit":
      return "updater.unsupported.noGit";
    case "remoteUnreachable":
      return "updater.unsupported.remoteUnreachable";
    default:
      return "updater.unsupported.other";
  }
}

/** The unsupported line: a code without words of its own is named in it (bugs §19), never only in a tooltip. */
export function unsupportedHint(t: (key: MessageKey, vars?: Record<string, string>) => string, code: unknown): string {
  const key = unsupportedHintKey(code as UpdateStatus["code"]);
  return key === "updater.unsupported.other" && typeof code === "string" && code ? t("updater.unsupported.otherCode", { code }) : t(key);
}
