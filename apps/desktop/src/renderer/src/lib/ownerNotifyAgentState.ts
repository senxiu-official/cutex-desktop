// One agent's owner_notify permission and delivery (cutex owner-notify-agent-allowlist, shared/ownerNotifyAgent):
// the 规则 popover's 可以通知你 row and Settings › 通知 › 单独设置的智能体 both read and write through this hook.
// Writes carry the read's revision; a 409 stale_revision shows a note and reloads, so the owner decides again.
import { useEffect, useRef, useState } from "react";
import type { OwnerNotifyAgentOverride } from "@cutex-desktop/protocol";
import type { DaemonApi } from "../../../shared/ipc";
import { agentNotifySwitch, isAgentBusy, retryWhileAgentBusy, type OwnerNotifyAgentPatch, type OwnerNotifyAgentView } from "../../../shared/ownerNotifyAgent";
import { useI18n, type MessageKey } from "../i18n";
import { knownOr } from "./unknownCode";
import { captureHostAction } from "./hostSwitch";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");

/** The delivery menu's words (a fixed set: no backend value reaches a key). */
export const deliveryLabel = (t: (k: MessageKey) => string, mode: OwnerNotifyAgentOverride | "default"): string =>
  mode === "force" ? t("owner-notify.allow.delivery.force") : mode === "mute" ? t("owner-notify.allow.delivery.mute") : t("owner-notify.allow.delivery.default");

export const OWNER_NOTIFY_DELIVERY: readonly (OwnerNotifyAgentOverride | "default")[] = ["default", "force", "mute"];

export function useOwnerNotifyAgent(hostId: string, api: DaemonApi, sessionId: string) {
  const { t } = useI18n();
  const [view, setView] = useState<OwnerNotifyAgentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const ticket = useRef(0);
  const load = async () => {
    const mine = ++ticket.current;
    try {
      const next = await api.ownerNotifyAgent(sessionId);
      if (mine === ticket.current) { setView(next); setError(null); }
    } catch (e) { if (mine === ticket.current) setError(errorText(e)); }
  };
  useEffect(() => { setView(null); setChanged(false); void load(); return () => { ticket.current++; }; }, [api, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Resolves to the new view, or null when the write failed or the host changed meanwhile. */
  const write = async (patch: Omit<OwnerNotifyAgentPatch, "expectedRevision">): Promise<OwnerNotifyAgentView | null> => {
    if (!view || busy) return null;
    const current = captureHostAction(hostId);
    setBusy(true); setError(null);
    try {
      // agent_busy (going online / offline): retried a few times; the switch keeps its state until one succeeds.
      const next = await retryWhileAgentBusy(() => api.patchOwnerNotifyAgent(sessionId, { expectedRevision: view.revision, ...patch }));
      if (!current()) return null;
      setView(next); setChanged(true);
      return next;
    } catch (e) {
      if (!current()) return null;
      const text = errorText(e);
      setError(/\bstale_revision\b/.test(text) ? t("owner-notify.allow.stale") : isAgentBusy(e) ? t("owner-notify.allow.busy") : text);
      void load();
      return null;
    } finally { setBusy(false); }
  };

  const state = view ? agentNotifySwitch(view) : null;
  const on = !!state && (state.kind === "byAudience" || ((state.kind === "grant" || state.kind === "inactive") && state.allowed));
  const locked = !state || state.kind === "audienceNone" || state.kind === "byAudience" || (state.kind === "inactive" && !state.allowed);
  const sub = !state ? "…"
    : state.kind === "audienceNone" ? t("owner-notify.allow.state.none")
    : state.kind === "byAudience" ? knownOr(t, "owner-notify.allow.state.audience", state.audience, "owner-notify.allow.state.audience.other")
    : state.kind === "inactive" ? t("owner-notify.allow.state.inactive")
    : state.allowed ? t("owner-notify.allow.state.granted") : t("owner-notify.allow.state.off");
  const lockTip = !state ? undefined
    : state.kind === "audienceNone" ? t("owner-notify.allow.lock.none")
    : state.kind === "byAudience" ? t("owner-notify.allow.lock.audience")
    : state.kind === "inactive" && !state.allowed ? t("owner-notify.allow.state.inactive")
    : undefined;
  const delivery: OwnerNotifyAgentOverride | "default" = view?.deliveryOverride ?? "default";
  return { view, state, on, locked, sub, lockTip, delivery, error, busy, changed, write, reload: load };
}
