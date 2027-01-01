import { uiFailure, uiFailureCode, unconfirmedWrite, type UiTranslate } from "../../lib/uiFailure";

export function markFailure(t: UiTranslate, error: unknown): string {
  const code = uiFailureCode(error);
  if (code === "job_conflict") return t("jobs.mark.conflict", { error: t("toolError.revision_conflict") });
  const uncertain = unconfirmedWrite(code);
  const reason = code === "job_not_found" ? t("toolError.not_found")
    : code === "job_service_unauthorized" ? t("actionFailure.permission") : uiFailure(t, error, uncertain ? "actionFailure.uncertain" : undefined);
  return uncertain ? `${t("jobs.mark.title")} · ${reason}` : t("jobs.mark.failed", { error: reason });
}
