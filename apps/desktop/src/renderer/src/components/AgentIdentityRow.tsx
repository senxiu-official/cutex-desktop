// cutex's agent identity event (lib/agentIdentity) as one 「身份已更新 · 当前：…」 tip: who the agent is now (nothing
// inferred about what changed); opened, the identity field by field; the text as delivered behind 显示原文
// (SystemTipShell).
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { identityDetails, identityLine, parseIdentity } from "../lib/agentIdentity";
import { SystemTipShell } from "./SystemEventRow";

export function AgentIdentityRow({ text, raw, onContextMenu }: { text: string; raw: string; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const now = useMemo(() => parseIdentity(text), [text]);
  // Not the shape cutex documents: the kind only, the text as written in the details (no JSON parsed out of it).
  const summary = now ? identityLine(t, now) : t("agentIdentity.kind");
  const details = now ? identityDetails(t, now) : raw;
  return <SystemTipShell kind="agentIdentity" label={t("agentIdentity.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}
