// 可以通知你 in the 规则 popover's Cutex page (owner 2026-12-11; cutex owner-notify-agent-allowlist, shared/ownerNotifyAgent):
// the owner lets this agent use owner_notify although the global audience leaves it out. Not an approval rule: it has no
// expiry (the popover's 新打开的有效 does not apply) and stays until turned off. An agent that has the tool anyway
// (Director / owner-created under the default audience) shows on, with why, and cannot be turned off here; the global
// 不开放 disables it (the hover says where to change that). The delivery menu (默认 / 强制送达 / 静音) sits beside it.
import { Icon } from "@cutex-desktop/ui-icons";
import type { DaemonApi } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { deliveryLabel, OWNER_NOTIFY_DELIVERY as DELIVERY, useOwnerNotifyAgent } from "../lib/ownerNotifyAgentState";
import { ErrorNote, InfoTip } from "./settings/Form";

export function OwnerNotifyAllowRow({ hostId, api, sessionId }: { hostId: string; api: DaemonApi; sessionId: string }) {
  const { t } = useI18n();
  const { view, state, on, locked, sub, lockTip, delivery, error, busy, changed, write } = useOwnerNotifyAgent(hostId, api, sessionId);
  const switchLabel = on ? t("owner-notify.allow.turnOff") : t("owner-notify.allow.turnOn");
  // The delivery menu applies once the agent can send (it is kept for an agent that later gets the tool).
  const showDelivery = !!view && view.toolAudience !== "none" && (view.toolAllowed || view.allowed || view.deliveryOverride !== null);

  return (
    <div data-owner-notify-allow={state?.kind ?? "loading"} className="mt-2 border-t border-border pt-2">
      <div className={`flex items-center gap-2.5 rounded-inner px-2 py-1.5 ${on ? "bg-surface-2/60" : ""}`}>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-ctl" style={{ color: "hsl(32 80% 48%)", background: "color-mix(in srgb, hsl(32 80% 48%) 15%, transparent)" }}>
          <Icon name="notification" size="sm" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-meta">
            <span className="min-w-0 truncate">{t("owner-notify.allow.label")}</span>
            <InfoTip>{t("owner-notify.allow.info")}</InfoTip>
          </span>
          <span className="block truncate text-caption text-subtle" data-owner-notify-allow-state="">{sub}</span>
        </span>
        {showDelivery && (
          <span role="radiogroup" aria-label={t("owner-notify.allow.delivery")} data-tip={t("owner-notify.allow.deliveryHint")} className="flex shrink-0 rounded-full bg-surface-2 p-0.5">
            {DELIVERY.map((mode) => (
              <button key={mode} type="button" role="radio" aria-checked={delivery === mode} disabled={busy || (!view?.active && mode !== "default")} data-owner-notify-delivery={mode}
                onClick={() => delivery !== mode && void write({ deliveryOverride: mode === "default" ? null : mode })}
                className={`rounded-full px-2 py-0.5 text-caption disabled:opacity-40 ${delivery === mode ? "bg-background text-foreground shadow-e1" : "text-muted hover:text-foreground"}`}>
                {deliveryLabel(t, mode)}
              </button>
            ))}
          </span>
        )}
        <span data-tip={lockTip ?? switchLabel} className="shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${t("owner-notify.allow.label")}: ${lockTip ?? switchLabel}`}
            disabled={busy || locked}
            onClick={() => void write({ allowed: !on })}
            data-owner-notify-switch=""
            className={`relative block h-[18px] w-[30px] rounded-full border transition-colors disabled:opacity-40 ${on ? "border-accent bg-accent" : "border-border bg-surface-2"}`}
          >
            <span className={`absolute top-px size-3.5 rounded-full shadow-e1 transition-[left] ${on ? "left-[13px] bg-on-accent" : "left-px bg-white"}`} />
          </button>
        </span>
      </div>
      {changed && view?.toolListRequiresRestart && <p role="status" className="mt-1 px-2 text-caption text-muted" data-owner-notify-restart="">{t("owner-notify.allow.restart")}</p>}
      {error && <div className="mt-1"><ErrorNote>{error}</ErrorNote></div>}
    </div>
  );
}
