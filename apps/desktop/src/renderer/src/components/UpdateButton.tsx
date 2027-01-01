// Sidebar footer button next to 设置: hidden while the install is current; shows when the update
// source has newer commits, runs the update after a confirm dialog (pull → install → build → package →
// switch → relaunch; design 013) and shows the running step or the failure.
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { confirmDialog } from "../lib/contextMenu";
import { ArmedButton } from "./ArmedButton";
import { useApp } from "../store";
import { updateButtonVisible, updateErrorHint, updateSummary, useUpdateStatus } from "../lib/update";

export function UpdateButton({ iconOnly = false }: { iconOnly?: boolean } = {}) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const status = useUpdateStatus();
  if (!updateButtonVisible(status) || !status) return null;
  const latest = status.latest;
  const summary = latest ? updateSummary(t, latest, status.channel) : "";
  if (status.state === "updating" || status.state === "ready") {
    const label = status.state === "ready" ? t("update.restarting") : t(`update.step.${status.step ?? "pull"}` as MessageKey);
    return (
      <span data-update-button="" className={`ml-auto flex items-center gap-1.5 rounded py-1 text-accent ${iconOnly ? "px-1.5" : "px-2"}`} title={iconOnly ? [label, summary].filter(Boolean).join("\n") : summary}>
        <Icon name="loading" className="animate-spin" />
        {!iconOnly && label}
      </span>
    );
  }
  const failed = status.state === "error";
  const pad = iconOnly ? "px-1.5" : "px-2";
  if (failed && status.restartToRecover) {
    // Only the next start can resume the switch: quit completely and reopen through `current`. A restart is reversible,
    // so it is the in-place click-twice (like 重启运行时), not a dialog (owner: confirm only what cannot be undone).
    return (
      <ArmedButton data-update-button="" data-update-restart="" tip={t("update.restartToRecover")} hint={t("update.restartArmed")}
        label={iconOnly ? t("update.restartNeeded") : undefined} onConfirm={() => void bridge.update?.restartToRecover?.()}
        shape={`ml-auto flex items-center gap-1.5 rounded py-1 ${pad}`} idle="text-danger-text hover:bg-surface-2">
        <Icon name="warning" />
        {!iconOnly && t("update.restartNeeded")}
        {!iconOnly && <Icon name="retry" size="xs" />}
      </ArmedButton>
    );
  }
  if (failed && status.manualRecovery) {
    // A restart already did not resume it: the press opens 设置 › 更新 (reason, details and the update log).
    return (
      <button type="button" data-update-button="" data-update-manual="" data-tip={t("update.manualRecovery")} onClick={() => openSettings("updates")}
        aria-label={iconOnly ? t("update.manualNeeded") : undefined}
        className={`ml-auto flex items-center gap-1.5 rounded py-1 text-danger-text hover:bg-surface-2 ${pad}`}>
        <Icon name="warning" />
        {!iconOnly && t("update.manualNeeded")}
      </button>
    );
  }
  return (
    <button
      data-update-button=""
      // Design 013: an app update is big and rare — one click asks first (it restarts the app).
      onClick={() => void confirmDialog(t("update.confirm", { summary: [summary || t("update.button"), latest?.sourceBuild ? t("update.sourceConfirm", { branch: status.channel ?? "main" }) : ""].filter(Boolean).join("\n\n") }), false, { ok: t("update.confirmOk"), cancel: t("settings.cancel") }).then((yes) => yes && void bridge.update?.apply())}
      title={failed ? `${t("update.failed")}\n${updateErrorHint(t, status.error) ?? status.error ?? ""}` : iconOnly ? [t("update.button"), summary].filter(Boolean).join("\n") : summary}
      aria-label={iconOnly ? t(failed ? "update.retry" : "update.button") : undefined}
      // `iconOnly`: the sidebar's avatar rail (the label in the tooltip).
      className={`ml-auto flex items-center gap-1.5 rounded py-1 hover:bg-surface-2 ${iconOnly ? "px-1.5" : "px-2"} ${failed ? "text-danger" : "text-accent"}`}
    >
      {failed ? <Icon name="warning" /> : <Icon name="upgrade" />}
      {!iconOnly && (failed ? t("update.retry") : t("update.button"))}
      {failed && !iconOnly && <Icon name="retry" size="xs" />}
    </button>
  );
}
