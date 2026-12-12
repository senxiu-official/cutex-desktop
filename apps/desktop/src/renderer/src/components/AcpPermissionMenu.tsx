// Kimi / DSH permission menu in the composer (owner 2026-12-04: Kimi agents asked for every command, with nothing to
// change it). The choice is the session's own sandbox / approval pair (`cutex/session/defaults/update` sandboxMode /
// approvalPolicy, lib/acpPermissions); the runtime reads it when it starts, so the menu says it applies at the next start.
import { useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { useApp } from "../store";
import { ACP_APPROVALS, ACP_PRESET_NAMES, ACP_PRESETS, acpDefaultsPatch, acpPresetOf, acpSessionPair, isAcpApproval, type AcpApproval, type AcpPreset } from "../lib/acpPermissions";
import { Menu } from "./Menu";

/** The trigger / status text of a session's pair. */
export function acpPermissionLabelKey(choice: AcpPreset | "default" | "custom"): MessageKey {
  if (choice === "default") return "acpPermission.default";
  if (choice === "custom") return "composer.mode.custom";
  if (choice === "workspace") return "launch.sandbox.workspace-write";
  return `composer.mode.${choice}`;
}

export function AcpPermissionMenu({ hostId, sessionId, session, runtime, openSignal }: {
  hostId: string;
  sessionId: string;
  session: SessionResource | undefined;
  runtime: "kimi" | "dsh";
  openSignal?: number;
}) {
  const { t } = useI18n();
  const [problem, setProblem] = useState<string | null>(null);
  const pair = acpSessionPair(session?.runtimeDefaults as Record<string, unknown> | null | undefined);
  const choice = acpPresetOf(pair);
  const pick = async (p: AcpPreset) => {
    if (p === choice) return;
    setProblem(null);
    const patch = acpDefaultsPatch(ACP_PRESETS[p]);
    try {
      await useApp.getState().sessionAction(sessionId, "cutex/session/defaults/update", session ? { patch, expectedRevision: session.revision } : { patch }, hostId);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setProblem(text);
      useApp.getState().notify(t("acpPermission.failed", { error: text }), "error");
    }
  };
  return (
    <Menu<AcpPreset>
      title={t("composer.permissionTitle")}
      openSignal={openSignal}
      trigger={<span data-acp-permission={runtime} data-guide-target="composer-mode" className={`trim-cap whitespace-nowrap ${choice === "full" ? "text-warn" : ""}`}>{t(acpPermissionLabelKey(choice))}</span>}
      items={ACP_PRESET_NAMES.map((p) => ({ value: p, label: t(acpPermissionLabelKey(p)), description: t(`acpPermission.hint.${p}` as MessageKey) }))}
      selected={choice === "default" || choice === "custom" ? null : choice}
      onSelect={(p) => void pick(p)}
      footer={
        <div className="mt-1 border-t border-border px-2.5 pt-1.5 pb-1 text-xs text-subtle" data-acp-permission-note="">
          {choice === "default" && <p>{t("acpPermission.defaultNote")}</p>}
          {choice === "custom" && <p>{t("acpPermission.customNote", { sandbox: pair.sandbox ? t(`launch.sandbox.${pair.sandbox}`) : "—", approval: pair.approval ? t(pair.approval === "never" ? "acpPermission.approval.never" : "acpPermission.approval.onRequest") : "—" })}</p>}
          {runtime === "kimi" && <p>{t("acpPermission.kimiNote")}</p>}
          <p>{t("acpPermission.nextStart")}</p>
          {problem && <p className="text-danger">{problem}</p>}
        </div>
      }
    />
  );
}

/**
 * Gemini (Antigravity) tool approval in the composer (owner 2026-12-10: 「Gemini 工具许可」 did nothing). Gemini has no
 * Cutex workspace sandbox, so only the session's `approvalPolicy` is written (`cutex/session/defaults/update`); the
 * runtime reads it when it comes online. `never` makes Gemini reject every tool that needs approval (cutex r327: an
 * older host's migrated default), so 询问 is the recommended choice. A value this app does not know is shown as is.
 */
export function GeminiApprovalMenu({ hostId, sessionId, session, noSandbox, openSignal }: {
  hostId: string;
  sessionId: string;
  session: SessionResource | undefined;
  noSandbox: boolean;
  openSignal?: number;
}) {
  const { t } = useI18n();
  const [problem, setProblem] = useState<string | null>(null);
  const raw = (session?.runtimeDefaults as Record<string, unknown> | null | undefined)?.approvalPolicy;
  const current: AcpApproval | null = isAcpApproval(raw) ? raw : null;
  const unknown = raw != null && raw !== "" && !current ? String(raw) : null;
  const label = (v: AcpApproval) => t(v === "never" ? "antigravity.approval.never" : "antigravity.approval.onRequest");
  const shown = current ? label(current) : unknown ?? t("antigravity.approval.unset");
  const pick = async (approval: AcpApproval) => {
    if (approval === current) return;
    setProblem(null);
    try {
      await useApp.getState().sessionAction(sessionId, "cutex/session/defaults/update", session ? { patch: acpDefaultsPatch({ approval }), expectedRevision: session.revision } : { patch: acpDefaultsPatch({ approval }) }, hostId);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setProblem(text);
      useApp.getState().notify(t("acpPermission.failed", { error: text }), "error");
    }
  };
  return (
    <Menu<AcpApproval>
      title={t("antigravity.permission.chip")}
      openSignal={openSignal}
      // Owner 2026-12-10 (「gemini 这个最难看」): only the mode word, as Codex / Claude show theirs; what the word does not
      // say (whose setting, no workspace sandbox) is in the hover and the menu. The accent only for 不询问 (tools that
      // need approval are refused). One word per state, so later ones (r329: 自动批准, 本会话总是允许) fit the same slot.
      triggerTitle={[t("antigravity.permission.tip", { value: shown }), noSandbox ? t("antigravity.approval.noSandboxNote") : null].filter(Boolean).join("\n")}
      trigger={
        <span data-acp-permission="antigravity" data-gemini-approval={current ?? unknown ?? "unset"} data-acp-no-sandbox={noSandbox ? "" : undefined} data-guide-target="composer-mode" className={`trim-cap whitespace-nowrap ${current === "never" ? "text-warn" : ""}`}>{shown}</span>
      }
      items={ACP_APPROVALS.map((v) => ({ value: v, label: label(v), description: t(v === "never" ? "antigravity.approval.hint.never" : "antigravity.approval.hint.onRequest") }))}
      selected={current}
      onSelect={(v) => void pick(v)}
      footer={
        <div className="mt-1 border-t border-border px-2.5 pt-1.5 pb-1 text-xs text-subtle" data-acp-permission-note="">
          {unknown && <p>{t("antigravity.approval.unknown", { value: unknown })}</p>}
          {noSandbox && <p>{t("antigravity.approval.noSandboxNote")}</p>}
          <p>{t("antigravity.approval.nextOnline")}</p>
          {problem && <p className="text-danger">{problem}</p>}
        </div>
      }
    />
  );
}
