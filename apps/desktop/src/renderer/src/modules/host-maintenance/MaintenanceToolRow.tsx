import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { ICONS } from "@cutex-desktop/ui-icons";
import { scopeHosts } from "../../../../shared/hosts";
import { HOST_MAINTENANCE_FEATURE, MAINTENANCE_PHASES } from "../../../../shared/hostMaintenance";
import { HOST_UPGRADE_FEATURE } from "../../../../shared/hostUpgrade";
import { PlainToolRow } from "../../components/PlainToolRow";
import { useI18n, type MessageKey } from "../../i18n";
import { actionFailureText, historyActionFailure } from "../../lib/actionFailure";
import { hostData, type HostDataSource } from "../../lib/hostScope";
import { taskRowOutcome } from "../../lib/taskRows";
import type { RawItem } from "../../lib/timeline";
import { maintenanceToolName, maintenanceToolTitle } from "../../lib/toolHistoryTitle";
import { isRunning } from "../../lib/workGroups";
import { useApp } from "../../store";
import { useTimelineContext } from "../timelineItemsView";
import { openMaintenance } from "./open";
import { hostMaintenanceState, useMaintenanceStore, type HostMaintenanceState } from "./store";

function phaseKey(phase: unknown): MessageKey {
  const known = MAINTENANCE_PHASES.find(value => value === phase);
  return known ? `host-maintenance.phase.${known}` : "host-maintenance.phase.other";
}

function canOpenMaintenance(state: HostDataSource, snapshot: HostMaintenanceState | undefined, hostId: string, operationId: string | null): boolean {
  if (!snapshot?.snapshot || snapshot.error) return false;
  const host = hostData(state, hostId);
  if (host?.daemon.kind !== "connected" || !host.features.has(HOST_MAINTENANCE_FEATURE)) return false;
  if (!host.focus && !scopeHosts(state.hosts).includes(hostId)) return false;
  const operation = snapshot.snapshot.operation;
  if (operationId) return operation?.operationId === operationId;
  // Unified hosts have no maintenance card until an operation exists.
  return !!operation || !host.features.has(HOST_UPGRADE_FEATURE);
}

export function MaintenanceToolRow({ item }: { item: RawItem }) {
  const { hostId } = useTimelineContext();
  const { t } = useI18n();
  const tool = maintenanceToolName(item);
  const checking = tool === "host_maintenance_status";
  const running = isRunning(item);
  const { action, mode } = toolArgs(item);
  const outcome = running ? null : taskRowOutcome(item);
  const feedback = historyActionFailure(item, outcome);
  const receipt = !running && !outcome ? toolResult(item) : null;
  const result = receipt?.ok === true ? record(receipt.result) : null;
  const operation = checking ? record(result?.operation) : result;
  const candidate = operation?.operationId;
  const operationId = typeof candidate === "string" && /^[a-z0-9-]{1,64}$/i.test(candidate) ? candidate : null;
  const revision = result?.revision;
  const accepted = !checking && !!operationId && typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0;
  const count = checking && Array.isArray(result?.plans) ? result.plans.length : null;
  const readStatus = checking && !!result && (count !== null || !!operation);
  const hasDestination = accepted || (readStatus && (result?.operation === null || !!operationId));
  const snapshot = useMaintenanceStore(state => hasDestination ? state.byHost[hostId] : undefined);
  const canOpen = useApp(state => hasDestination && canOpenMaintenance(state, snapshot, hostId, operationId));
  const phase = operation ? t(phaseKey(operation.phase)) : result?.operation === null ? t("host-maintenance.timeline.noOperation") : null;
  const modeKey = mode === "backendOnly" ? "host-maintenance.mode.backendOnly" : mode === "runtimeUpgrade" ? "host-maintenance.mode.runtimeUpgrade" : null;
  const planMode = tool === "host_maintenance_start" && modeKey ? t(modeKey) : null;
  const summary = accepted ? [planMode, t("host-maintenance.timeline.accepted"), phase]
    : readStatus ? [count !== null ? t("host-maintenance.timeline.plans", { n: count }) : null, phase]
      : !running && !outcome ? [t("host-maintenance.timeline.unknown")] : [];
  const detail = feedback.reason ? actionFailureText(t, feedback) : summary.filter(Boolean).join(" · ");
  const open = () => {
    if (canOpenMaintenance(useApp.getState(), hostMaintenanceState(hostId), hostId, operationId)) openMaintenance(hostId);
  };
  // Keep lifecycle and the projected wording. Neither arguments nor free-form errors enter the row.
  const safeItem: RawItem = { type: item.type, id: item.id, status: feedback.status, durationMs: item.durationMs };
  return <PlainToolRow item={safeItem} presentation={{
    kind: "hostMaintenance", key: maintenanceToolTitle(tool, action), icon: ICONS.repaired, detail,
    outcome: feedback.outcome,
    details: <div className="space-y-1 text-subtle">
      {detail && <p>{detail}</p>}
      {canOpen && <button type="button" className="text-accent hover:underline" onClick={open}>
        {t(operationId ? "host-maintenance.timeline.openOperation" : "host-maintenance.timeline.openStatus")}
      </button>}
    </div>,
  }} />;
}
