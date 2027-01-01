// The tray's 维护升级 button: shown only while a host's maintenance operation runs (also while its daemon restarts — the
// last snapshot stays). The tip says the step; a click opens the card (Settings → 后端更新).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { knownOr } from "../../lib/unknownCode";
import { isActive } from "./model";
import { openMaintenance } from "./open";
import { useMaintenanceStore } from "./store";

export function MaintenanceTrayButton() {
  const { t } = useI18n();
  // A string (a new object each read would re-render forever): "<hostId>\n<phase>".
  const key = useMaintenanceStore((s) => {
    for (const [hostId, h] of Object.entries(s.byHost)) if (isActive(h.snapshot?.operation)) return `${hostId}\n${h.snapshot!.operation!.phase}`;
    return null;
  });
  if (!key) return null;
  const [hostId, phase] = key.split("\n") as [string, string];
  const running = { hostId, phase };
  const label = t("host-maintenance.tray", { phase: knownOr(t, "host-maintenance.phase", running.phase, "host-maintenance.phase.other") });
  return (
    <button type="button" data-tray-item="" data-host-maintenance-tray={running.phase} className="tray-item relative" data-tip={label} aria-label={label} onClick={() => openMaintenance(running.hostId)}>
      <Icon name="paused" size="md" aria-hidden className={running.phase === "recovering" ? "text-danger" : "text-accent"} />
      <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-accent" />
    </button>
  );
}
