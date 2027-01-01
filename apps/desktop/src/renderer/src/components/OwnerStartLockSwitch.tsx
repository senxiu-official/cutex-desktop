// 主人启动锁 in 编辑信息… (cutex `runtime-owner-start-lock`, owner 2026-12-19; shared/ownerStartLock). Sits with the
// dialog's other start switches (使用项目记忆, 开机自动上线) because it decides who may start the agent. Unlike them it
// is written the moment it is ticked — no second confirm (owner) — so its label says 「立即生效」 and 确定 / 取消 do
// not touch it. What it shows is cutex's value (read again when the panel opens, and whenever the host's sessions are
// read), or the value asked for while a write is on its way (lib/ownerStartLock keeps the write across panels). A
// refusal shows right under it, in words where the app knows the code and with cutex's own code otherwise (memory
// feedback-show-unknown-codes), scrolled into view in a short window. When the last write's outcome could not be read
// back the switch shows no value (indeterminate, not the cached one) with the warning, until a read succeeds.
import { useEffect, useId, useRef } from "react";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { liveStartLock, openStartLockPanel, useStartLockWrite, writeStartLock } from "../lib/ownerStartLock";
import { InfoTip, Toggle } from "./settings/Form";

export function OwnerStartLockSwitch({ host, sessionId, name }: { host: string; sessionId: string; name: string }) {
  const { t } = useI18n();
  const controlId = useId();
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const live = useApp((state) => liveStartLock(state, host, sessionId));
  const write = useStartLockWrite(host, sessionId);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const close = openStartLockPanel(host, sessionId);
    // The newest value when the panel opens (another device may have changed it).
    void useApp.getState().refreshHostSidebar(host);
    return close;
  }, [host, sessionId]);
  useEffect(() => {
    if (write.error) errorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [write.error]);
  const sending = write.pending !== undefined;
  const unknown = !sending && write.unknown === true;
  const on = write.pending ?? live;
  return (
    <div data-agent-info-start-lock={unknown ? "unknown" : on ? "on" : "off"} data-sending={sending ? "" : undefined}>
      <div className="flex items-center gap-2 text-sm">
        <Toggle id={controlId} data-testid="agent-info-start-lock" checked={unknown ? null : on} disabled={sending} aria-describedby={write.error ? `${hintId} ${errorId}` : hintId} onChange={(next) => void writeStartLock(host, sessionId, next, name, t)} size="sm" />
        <label htmlFor={controlId} className="cursor-pointer text-foreground">{t("agent-config.startLock.label")}</label>
        <InfoTip id={hintId}>{t("agent-config.startLock.hint")}</InfoTip>
      </div>
      {write.error && <p ref={errorRef} id={errorId} role="alert" data-testid="agent-info-start-lock-error" className="mt-1 pl-9 text-caption/[inherit] text-danger-text">{write.error}</p>}
    </div>
  );
}
