// 额度用完后自动继续 on the agent page's 规则 › 额度 (owner 2026-12-29: it could not be found; it was a menu-style row at
// the end of the page and in the agent menu only). Written the moment it is changed, like the start switches; an agent
// that cannot have it keeps the control, off, with why (lib/quotaContinue quotaContinueSupport).
// With layered defaults (cutex quota-auto-continue-layers-v1, delegation bf29a6) it is three choices, 跟随账号 / 开 / 关,
// with what applies and where it comes from underneath: 「开（跟随账号 Example Account）」.
import { useId, useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { QUOTA_CONTINUE_RUNTIMES, type QuotaContinueView, type QuotaSetting } from "../../../shared/quotaContinue";
import { useI18n } from "../i18n";
import type { AgentRuntime } from "../lib/agentFeatures";
import { runtimeOf } from "../lib/agentList";
import { DEFAULT_VIEW, quotaContinueSupport, quotaLayersSupported, setQuotaContinue, setQuotaContinueSetting, useQuotaContinue } from "../lib/quotaContinue";
import { runtimeName } from "../lib/runtimeMark";
import { featuresOf, useApp } from "../store";
import { InfoTip, Segmented, Toggle } from "./settings/Form";

/** 「开（跟随账号 Example Account）」: what applies to the agent and the layer it comes from. */
function effectiveText(view: QuotaContinueView, t: ReturnType<typeof useI18n>["t"]): string {
  const state = t(view.enabled ? "quotaContinue.state.on" : "quotaContinue.state.off");
  if (view.source === "agent") return t("quotaContinue.effective.agent", { state });
  if (view.source === "account" && view.account) return t("quotaContinue.effective.account", { state, name: view.account.name });
  return t("quotaContinue.effective.global", { state });
}

export function QuotaContinueSwitch({ hostId, session }: { hostId: string; session: SessionResource }) {
  const { t, locale } = useI18n();
  const id = useId();
  const features = useApp((s) => featuresOf(s, hostId));
  const support = quotaContinueSupport(session, features);
  const sessionId = session.cutexSessionId;
  const view = useQuotaContinue(hostId, sessionId, support === "ok") ?? DEFAULT_VIEW(sessionId);
  const [pending, setPending] = useState<boolean | null>(null);
  const [pendingSetting, setPendingSetting] = useState<QuotaSetting | null>(null);
  const layered = support === "ok" && quotaLayersSupported(features) && view.setting !== undefined;
  const reason = support === "ok" ? null
    : support === "host" ? t("quotaContinue.needsHost")
    : t("quotaContinue.needsRuntime", { runtime: runtimeName(runtimeOf(session), locale), list: Object.keys(QUOTA_CONTINUE_RUNTIMES).map((r) => runtimeName(r as AgentRuntime, locale)).join(t("quotaContinue.listSep")) });
  const change = async (on: boolean) => {
    setPending(on);
    try { await setQuotaContinue(hostId, sessionId, on); } finally { setPending(null); }
  };
  const choose = async (setting: QuotaSetting) => {
    setPendingSetting(setting);
    try { await setQuotaContinueSetting(hostId, sessionId, setting); } finally { setPendingSetting(null); }
  };
  if (layered) {
    const inherit = view.account ? t("quotaContinue.setting.inheritAccount") : t("quotaContinue.setting.inheritGlobal");
    return (
      <div className="px-0.5 py-1" data-quota-continue-switch="layers" data-quota-continue-source={view.source}>
        <div className="flex min-h-6 flex-wrap items-center gap-2 text-sm">
          <span id={`${id}-label`} className="text-foreground">{t("quotaContinue.menu")}</span>
          <InfoTip id={`${id}-info`}>{t("quotaContinue.menuHint")}</InfoTip>
          <span className="ml-auto" data-testid="agent-quota-continue-setting">
            <Segmented<QuotaSetting>
              label={t("quotaContinue.menu")}
              value={pendingSetting ?? view.setting ?? "inherit"}
              disabled={pendingSetting !== null}
              onChange={(v) => void choose(v)}
              options={[
                { value: "inherit", label: inherit, title: t("quotaContinue.setting.inheritHint") },
                { value: "on", label: t("quotaContinue.state.on") },
                { value: "off", label: t("quotaContinue.state.off") },
              ]}
            />
          </span>
        </div>
        <p className="pt-0.5 text-caption/[inherit] text-subtle" data-quota-continue-effective="">{effectiveText(view, t)}</p>
      </div>
    );
  }
  return (
    <div className="px-0.5 py-1" data-quota-continue-switch={support}>
      <div className="flex min-h-6 items-center gap-2 text-sm">
        <Toggle id={`${id}-control`} size="sm" data-testid="agent-quota-continue" aria-describedby={`${id}-info`} checked={support === "ok" && (pending ?? view.enabled)} disabled={pending !== null} reason={reason} onChange={change} />
        <label htmlFor={`${id}-control`} className={reason ? "text-muted" : "cursor-pointer text-foreground"}>{t("quotaContinue.menu")}</label>
        <InfoTip id={`${id}-info`}>{t("quotaContinue.menuHint")}</InfoTip>
      </div>
      {reason && <p className="pt-0.5 pl-9 text-caption/[inherit] text-subtle" data-quota-continue-reason="">{reason}</p>}
    </div>
  );
}
