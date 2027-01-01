// The agent's start switches on its page's 管理 tab (owner 2026-12-22: out of 编辑信息, which keeps who the agent is):
// 使用项目记忆 (cutex agent-memory-injection, applies at the next launch), 开机自动上线 (runtime-auto-online-on-boot,
// owner-only) and 主人启动锁 (./OwnerStartLockSwitch). Each is written the moment it is ticked, as 主人启动锁 always was
// (no 保存; owner 2026-11-06: these never ask to confirm). While a write is on its way the box shows the value asked for
// and waits; a failed write says so under it and the box goes back to cutex's value.
import { useId, useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { MEMORY_INJECTION_FEATURE, memoryInjectionOf } from "../../../shared/memoryInjection";
import { AUTO_ONLINE_FEATURE, AUTO_ONLINE_METHOD, autoOnlineOf } from "../../../shared/autoOnline";
import { startLockSwitchOf } from "../../../shared/ownerStartLock";
import { useI18n } from "../i18n";
import { featuresOf, useApp } from "../store";
import type { SessionActionMethod } from "../../../shared/ipc";
import { InfoTip, Toggle } from "./settings/Form";
import { OwnerStartLockSwitch } from "./OwnerStartLockSwitch";

/** One switch written the moment it is flipped. `reason`: it cannot be changed now, and why (also read out under it). */
export function StartSwitch({ id, label, hint, value, nextLaunch, reason, write }: { id: string; label: string; hint?: string; value: boolean; nextLaunch?: string; reason?: string | null; write(on: boolean): Promise<void> }) {
  const { t } = useI18n();
  const controlId = useId();
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const on = pending ?? value;
  const change = async (next: boolean) => {
    setPending(next);
    setError(null);
    try {
      await write(next);
    } catch (e) {
      setError(t("conversation.agentPage.switchFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setPending(null);
    }
  };
  return (
    <div data-agent-start-switch={id} data-on={on ? "" : undefined} data-sending={pending !== null ? "" : undefined}>
      <div className="flex items-center gap-2 text-sm">
        <Toggle id={controlId} data-testid={`agent-start-${id}`} aria-describedby={[hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined} checked={on} disabled={pending !== null} reason={reason} onChange={change} size="sm" />
        <label htmlFor={controlId} className="cursor-pointer text-foreground">{label}</label>
        {hint && <InfoTip id={hintId}>{hint}</InfoTip>}
        {nextLaunch && <span className="rounded bg-attention-soft px-1 text-caption text-warn-text">{nextLaunch}</span>}
      </div>
      {reason && <p data-testid={`agent-start-${id}-reason`} className="mt-1 pl-9 text-caption/[inherit] text-subtle">{reason}</p>}
      {error && <p id={errorId} role="alert" data-testid={`agent-start-${id}-error`} className="mt-1 pl-9 text-caption/[inherit] text-danger-text">{error}</p>}
    </div>
  );
}

/** 开机自动上线 shows where the host has it and reports the agent's value (as 编辑信息 did). */
const autoOnlineShown = (session: SessionResource, features: ReadonlySet<string>) => features.has(AUTO_ONLINE_FEATURE) && autoOnlineOf(session) !== undefined;

/** Whether the agent has any start switch on its host (the 管理 tab leaves the group out otherwise). */
export function hasStartSwitches(session: SessionResource, hostId: string, features: ReadonlySet<string>): boolean {
  const live = session.lifecycle !== "retired";
  return (live && (features.has(MEMORY_INJECTION_FEATURE) || autoOnlineShown(session, features))) || !!startLockSwitchOf(features, session, hostId);
}

export function AgentStartSwitches({ session, hostId }: { session: SessionResource; hostId: string }) {
  const { t } = useI18n();
  const features = useApp((s) => featuresOf(s, hostId));
  const id = session.cutexSessionId;
  const live = session.lifecycle !== "retired";
  const lock = startLockSwitchOf(features, session, hostId);
  // The store reads the agent's row again after the action, so the box then shows cutex's value.
  const run = async (method: SessionActionMethod, params: Record<string, unknown>) => { await useApp.getState().sessionAction(id, method, params, hostId); };
  return (
    <div className="space-y-2 px-0.5 py-1" data-agent-start-switches="">
      {live && features.has(MEMORY_INJECTION_FEATURE) && (
        <StartSwitch id="memory" label={t("agent-config.memoryInjection.label")} hint={t("agent-config.memoryInjection.infoHint")} value={memoryInjectionOf(session) ?? true}
          write={(on) => run("cutex/session/defaults/update", { patch: { memoryInjection: on } })} />
      )}
      {live && autoOnlineShown(session, features) && (
        <StartSwitch id="auto-online" label={t("agent-config.autoOnline.label")} hint={t(lock ? "agent-config.autoOnline.hintWithLock" : "agent-config.autoOnline.hint")} value={autoOnlineOf(session) ?? false}
          write={(on) => run(AUTO_ONLINE_METHOD, { enabled: on })} />
      )}
      {lock && <OwnerStartLockSwitch {...lock} />}
    </div>
  );
}
