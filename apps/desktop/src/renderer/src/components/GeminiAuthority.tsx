// Who approves a Gemini agent's own tools (owner decision 2026-12-10, lib/geminiAuthority): the choice in its rules
// panel and the one-time prompt after the owner's first message. No second confirmation: every choice here can be
// changed back (owner rule: confirm only irreversible actions). A saved choice the running agy has not applied yet
// says when it will (after this turn / at the next start); a 跳过审批 change waits for agy's restart in either mode.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { InfoTip } from "./settings/Form";
import { btn } from "./Button";
import { geminiChoiceWaiting, geminiEffective, geminiSkipWaiting, savedNativeMode, type GeminiApprovalState, type GeminiAuthority, type GeminiAuthorityPatch } from "../lib/geminiAuthority";
import { saveGeminiAuthority } from "../lib/geminiAuthoritySave";
import { useAuthorityNow, useNativeModeLabel } from "../lib/geminiAuthorityWords";

/** Saves one owner choice; the session's next state comes back from cutex. Returns the error text, or null. */
function useSaveAuthority(hostId: string, sessionId: string) {
  const { t } = useI18n();
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (patch: GeminiAuthorityPatch) => {
    setProblem(null);
    try {
      await saveGeminiAuthority(hostId, sessionId, patch);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setProblem(text);
      useApp.getState().notify(t("antigravity.authority.failed", { error: text }), "error");
    }
  };
  return { save, problem };
}

const SEGMENT = "flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1 text-meta";

/** The choice in Gemini's rules panel (above the Cutex auto-approve list). */
export function GeminiAuthorityPanel({ hostId, sessionId, state }: { hostId: string; sessionId: string; state: GeminiApprovalState }) {
  const { t } = useI18n();
  const { save, problem } = useSaveAuthority(hostId, sessionId);
  const modeLabel = useNativeModeLabel();
  const now = useAuthorityNow();
  const native = state.authority === "native";
  const selectedMode = savedNativeMode(state);
  const skipShown = state.skipPermissionsPending ?? state.skipPermissions;
  const waiting = geminiChoiceWaiting(state);
  const skipWaiting = geminiSkipWaiting(state);
  const pick = (authority: GeminiAuthority) => { if (authority !== state.authority || !state.authorityChosen) void save({ authority }); };
  return (
    <div data-gemini-authority={state.authority} className="mb-2 rounded-inner bg-surface-2/60 px-2 py-2 text-xs">
      <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-muted">
        <span className="font-medium text-foreground">{t("antigravity.authority.title")}</span>
        {/* Settings-tooltip rule: the explanation sits behind (?), never as a paragraph in the panel. */}
        <InfoTip id="gemini-authority-help"><span className="whitespace-pre-line" data-gemini-authority-help="">{t("antigravity.authority.help")}</span></InfoTip>
        {waiting && (
          <span data-gemini-waiting={waiting} data-tip={t("antigravity.authority.waitTip", { now: now(state, geminiEffective(state)) })}
            className="ml-auto rounded-full bg-warn/15 px-1.5 text-caption text-warn-text">
            {t(waiting === "turn" ? "antigravity.authority.waitTurn" : "antigravity.authority.waitStart")}
          </span>
        )}
      </div>
      <div role="radiogroup" aria-label={t("antigravity.authority.title")} className="flex rounded-full bg-background/60 p-0.5">
        {(["cutex", "native"] as const).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={state.authority === id} data-gemini-authority-option={id} onClick={() => pick(id)}
            className={`${SEGMENT} ${state.authority === id ? "bg-background text-foreground shadow-e1" : "text-muted hover:text-foreground"}`}>
            <Icon name={id === "cutex" ? "approvals" : "toolSkill"} size="sm" />
            {t(id === "cutex" ? "antigravity.authority.cutex" : "antigravity.authority.native")}
          </button>
        ))}
      </div>
      {native && (
        <div className="mt-2 space-y-1.5 px-0.5" data-gemini-native="">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-subtle">{t("antigravity.authority.modeLabel")}</span>
            {state.nativeModes.length === 0 && <span className="text-subtle" data-gemini-no-modes="">{t("antigravity.authority.noModes")}</span>}
            {state.nativeModes.map((mode) => (
              <button key={mode} type="button" role="radio" aria-checked={selectedMode === mode} data-gemini-native-mode={mode}
                onClick={() => mode !== selectedMode && void save({ nativeMode: mode })}
                className={`rounded-full border px-2 py-0.5 ${selectedMode === mode ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-foreground"}`}>
                {modeLabel(mode, state.nativeModeNames)}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-2" data-gemini-skip="">
            <input type="checkbox" className="accent-[var(--color-accent)]" checked={skipShown} onChange={(e) => void save({ skipPermissions: e.target.checked })} />
            <span className="text-muted">{t("antigravity.authority.skip")}</span>
            {!skipWaiting && <span className="text-caption text-subtle">{t("antigravity.authority.skipHint")}</span>}
          </label>
        </div>
      )}
      {/* Either mode: switching back to Cutex while agy runs with the skip flag keeps it skipping until agy restarts. */}
      {skipWaiting && (
        <p data-gemini-skip-pending={skipWaiting} className="mt-1.5 flex items-center gap-1 px-0.5 text-caption text-warn-text">
          <Icon name="warning" size="xs" className="shrink-0" />
          {t(skipWaiting === "on" ? "antigravity.authority.skipOn" : "antigravity.authority.skipOff")}
        </p>
      )}
      {problem && <p className="mt-1.5 px-0.5 text-danger">{problem}</p>}
    </div>
  );
}

/**
 * The one-time question after the owner's first message to a Gemini agent while cutex says nothing was chosen. Picking
 * either side or closing it is recorded by cutex (closing = Cutex 接管), so it never asks again on any device.
 */
export function GeminiAuthorityPrompt({ hostId, sessionId, onOpenPanel }: { hostId: string; sessionId: string; onOpenPanel(): void }) {
  const { t } = useI18n();
  const { save, problem } = useSaveAuthority(hostId, sessionId);
  const [busy, setBusy] = useState(false);
  const choose = async (authority: GeminiAuthority) => { setBusy(true); try { await save({ authority }); } finally { setBusy(false); } };
  return (
    <div data-gemini-authority-prompt="" role="group" aria-label={t("antigravity.authority.prompt.title")} className="mx-auto mb-2 w-full rounded-card border border-border bg-surface px-3 py-2.5 text-sm shadow-e1">
      <div className="flex items-start gap-2">
        <Icon name="help" size="md" className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{t("antigravity.authority.prompt.title")}</div>
          <p className="mt-0.5 text-xs text-muted">{t("antigravity.authority.prompt.body")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <button type="button" disabled={busy} data-gemini-prompt="cutex" onClick={() => void choose("cutex")} className={btn({ variant: "primary", size: "sm" })}>{t("antigravity.authority.prompt.keep")}</button>
            <button type="button" disabled={busy} data-gemini-prompt="native" onClick={() => void choose("native")} className={btn({ size: "sm" })}>{t("antigravity.authority.prompt.native")}</button>
            <button type="button" data-gemini-prompt="open" onClick={onOpenPanel} className="px-1 text-accent hover:underline">{t("antigravity.authority.prompt.open")}</button>
          </div>
          {problem && <p className="mt-1 text-xs text-danger">{problem}</p>}
        </div>
        <button type="button" disabled={busy} data-gemini-prompt="dismiss" aria-label={t("antigravity.authority.prompt.dismiss")} data-tip={t("antigravity.authority.prompt.dismiss")} onClick={() => void choose("cutex")} className="shrink-0 rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground disabled:opacity-50"><Icon name="close" size="sm" /></button>
      </div>
    </div>
  );
}

/** Under a tool row agy allowed by itself (`approvedBy: "agy"`). */
export function AgyApprovedLine() {
  const { t } = useI18n();
  return (
    <div data-approved-by="agy" className="mt-0.5 ml-5 flex items-center gap-1 text-caption/[inherit] text-subtle" title={t("antigravity.authority.approvedByAgyTip")}>
      <Icon name="toolSkill" size="xs" className="shrink-0" />
      <span>{t("antigravity.authority.approvedByAgy")}</span>
    </div>
  );
}
