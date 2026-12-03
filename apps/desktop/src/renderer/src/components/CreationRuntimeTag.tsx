// Used only by the new-Profile and new-agent flows, never existing-agent/Profile surfaces.
import { useI18n } from "../i18n";
import { Tag } from "./Tag";
import { ACP_RUNTIME_INFO, isAcpRuntime } from "../lib/acpRuntimes";

export function CreationRuntimeTag({ runtime, enabled = true }: { runtime: string | null | undefined; enabled?: boolean }) {
  const { t } = useI18n();
  if (!enabled || !isAcpRuntime(runtime)) return null;
  return <Tag data-experimental-runtime={runtime} title={`${ACP_RUNTIME_INFO[runtime].label} · ${t("creation.experimentalHint")}`}>{t("creation.experimental")}</Tag>;
}
