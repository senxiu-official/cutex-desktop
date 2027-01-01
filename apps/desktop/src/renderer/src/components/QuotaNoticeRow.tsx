// A profile quota notice in the owner's interface language (agent-language contract batch 1, 2026-12-14): 「额度提醒 ·
// Pro / 5 小时：剩余约 8%，明天 05:00 恢复」 — read from its fields (`cutex.profileQuota.notice.v1`) or, before them, the
// old Chinese text (@cutex-desktop/cutex-client/systemEvents quotaNotice). Times are the host's (its time zone, named when
// it is not this computer's). The text the agent received stays behind 显示原文.
import type { QuotaNotice } from "@cutex-desktop/cutex-client/systemEvents";
import { useI18n } from "../i18n";
import { SystemTipShell } from "./SystemEventRow";
import { quotaNoticeTexts } from "../lib/systemNoticeTexts";

export function QuotaNoticeRow({ notice, raw, onContextMenu }: { notice: QuotaNotice; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const { summary, details } = quotaNoticeTexts(t, notice, Date.now());
  return <SystemTipShell kind="quota" label={t("quotaNotice.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}
