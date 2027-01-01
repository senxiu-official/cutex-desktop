// r308 Google Antigravity (Gemini): the host's Google sign-in in the 新建 Profile form and the Profile editor's 服务与凭证.
// A state tag, what cutex last saw (when / CLI version / tier / models), 刷新 (the official check on the host) and, when
// something is left to do, a short guide naming the host and the terminal command. Nothing is collected here.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { ANTIGRAVITY_LOGIN_COMMAND, antigravityGuide, antigravityTone } from "../../lib/antigravityGuide";
import type { AntigravityStatusState } from "../../lib/antigravityStatus";
import { useTargetHostLabel } from "../../lib/targetHost";
import { formatWhen } from "../../lib/time";
import { Tag } from "../Tag";
import { Button, IconButton, InfoTip, SettingRow } from "./Form";

export function CommandLine({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1" data-antigravity-command="">
      <code className="min-w-0 flex-1 font-mono text-xs break-all select-all">{text}</code>
      {copied && <span className="text-caption text-subtle">{t("antigravity.guide.copied")}</span>}
      <IconButton label={t("antigravity.guide.copy")} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
        <Icon name="copy" />
      </IconButton>
    </div>
  );
}

/** `state` from lib/antigravityStatus.useAntigravityStatus (the caller decides when it loads). Old hosts: nothing. */
export function AntigravityStatusBlock({ state }: { state: AntigravityStatusState }) {
  const { t, locale } = useI18n();
  if (state.missing) return null;
  const s = state.status;
  const facts = s ? [
    s.observedAt ? t("antigravity.status.observed", { time: formatWhen(Date.parse(s.observedAt) / 1000, Date.now(), locale) }) : null,
    s.cliVersion ? t("antigravity.status.cli", { version: s.cliVersion }) : null,
    s.tier ? t("antigravity.status.tier", { tier: s.tier }) : null,
    s.models.length ? t("antigravity.status.models", { n: s.models.length }) : null,
  ].filter(Boolean).join(" · ") : "";
  return (
    <>
    <SettingRow agents="newAgents" source="host" label={t("antigravity.status.title")} info={t("antigravity.status.info")}>
      <div className="flex min-w-0 flex-col items-end gap-1" data-antigravity-status={s?.status ?? "loading"}>
        <div className="flex items-center gap-2">
          {s ? <Tag tone={antigravityTone(s.status)}>{t(`antigravity.status.${s.status}`)}</Tag> : <span className="text-xs text-subtle">…</span>}
          <Button disabled={state.refreshing || state.loading} onClick={() => void state.refresh()}>{t("antigravity.refresh")}</Button>
        </div>
        {facts && <p className="text-caption text-subtle">{facts}</p>}
        {state.error && <p className="text-xs text-danger">{t("antigravity.refreshFailed", { reason: state.error })}</p>}
      </div>
    </SettingRow>
    <AntigravityGuide state={state} />
    </>
  );
}

/** The guide under the status row, when the host still needs something done (sign in, verify, install, check). */
function AntigravityGuide({ state }: { state: AntigravityStatusState }) {
  const { t } = useI18n();
  const host = useTargetHostLabel();
  const guide = state.status ? antigravityGuide(state.status.status) : null;
  if (state.missing || !guide) return null;
  return (
    <div className="mb-2 rounded-md border border-border bg-surface-2/40 px-3 py-2 text-xs text-muted" data-antigravity-guide={state.status!.status}>
      <p className="flex items-start gap-1">
        <span className="min-w-0 flex-1">{t(guide.text, { host })}</span>
        {guide.command && <InfoTip>{t("antigravity.guide.path")}</InfoTip>}
      </p>
      {guide.command && <CommandLine text={ANTIGRAVITY_LOGIN_COMMAND} />}
    </div>
  );
}
