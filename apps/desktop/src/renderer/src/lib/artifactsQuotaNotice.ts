// cutex's 成果库已满 owner notice (`systemKind: artifactsQuotaFull`) in this language: its English text names an internal
// setting, so the desktop says it in its own words and offers 设置 → 存储 → 成果库 for the host (owner 2026-12-23).
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { ARTIFACTS_QUOTA_NOTICE_KIND, quotaNoticeParts } from "../../../shared/artifactStore";
import type { MessageKey } from "../i18n";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function isArtifactsQuotaNotice(record: Pick<OwnerNotification, "systemKind">): boolean {
  return record.systemKind === ARTIFACTS_QUOTA_NOTICE_KIND;
}

/** The notice's text in this language: the numbers and the name when cutex's wording carries them. */
export function artifactsQuotaNoticeText(text: string, t: Translate): string {
  const p = quotaNoticeParts(text);
  return p ? t("artifactsQuota.notice", { used: p.usedGiB, quota: p.quotaGiB, name: p.name }) : t("artifactsQuota.noticeGeneric");
}
