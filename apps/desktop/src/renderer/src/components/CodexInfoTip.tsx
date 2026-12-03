// Owner 2026-12-01: Settings call the Codex runtime 「Codex」; the program stays cute-codex, said once in this (i).
import { useI18n } from "../i18n";
import { InfoTip } from "./settings/Form";

export function CodexInfoTip({ id }: { id?: string }) {
  const { t } = useI18n();
  return <InfoTip id={id}>{t("runtime.codexInfo")}</InfoTip>;
}
