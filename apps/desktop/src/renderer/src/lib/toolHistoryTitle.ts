import { toolArgs } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import { EXTERNAL_SUBAGENT_TITLES, externalSubagentToolName } from "./externalSubagentTool";
import { cutexToolName } from "./interactionTools";
import { managementHistory } from "./managementHistory";
import { reviewedToolHistory } from "./reviewedToolHistory";
import { jobToolTitle } from "./jobToolHistory";
import { isPaMemberRuntimeTool, paMemberRuntimeTitle } from "./paMemberRuntimeHistory";
import type { RawItem } from "./timeline";

function builtinCutexToolName(item: RawItem): string | null {
  return item.server === "cutex" || item.server === "claude" ? cutexToolName(item) : null;
}

export const isQuotaGuardTool = (item: RawItem): boolean => builtinCutexToolName(item) === "quota_guard";

export function quotaGuardToolTitle(action: unknown): MessageKey {
  switch (action) {
    case "get": return "quotaGuard.tool.get";
    case "set": return "quotaGuard.tool.set";
    case "clear": return "quotaGuard.tool.clear";
    case "resume_now": return "quotaGuard.tool.resume";
    default: return "quotaGuard.title";
  }
}

export function maintenanceToolName(item: RawItem) {
  const tool = builtinCutexToolName(item);
  return tool === "host_maintenance_status" || tool === "host_maintenance_start" || tool === "host_maintenance_command" ? tool : null;
}

export const isMaintenanceTool = (item: RawItem): boolean => maintenanceToolName(item) !== null;

export function maintenanceToolTitle(tool: ReturnType<typeof maintenanceToolName>, action: unknown): MessageKey {
  if (tool === "host_maintenance_status") return "host-maintenance.timeline.status";
  if (tool === "host_maintenance_start") return "host-maintenance.timeline.start";
  if (action === "cancel") return "host-maintenance.timeline.cancel";
  if (action === "interruptAgent") return "host-maintenance.timeline.interrupt";
  return "host-maintenance.timeline.command";
}

/** A receipt row's title alone is safe to reuse in a folded group. */
export function toolHistoryTitle(item: RawItem): MessageKey | null {
  if (isPaMemberRuntimeTool(item)) return paMemberRuntimeTitle(toolArgs(item).change);
  if (isQuotaGuardTool(item)) return quotaGuardToolTitle(toolArgs(item).action);
  const maintenance = maintenanceToolName(item);
  if (maintenance) return maintenanceToolTitle(maintenance, toolArgs(item).action);
  const management = managementHistory(item);
  if (management) return management.title;
  const reviewed = reviewedToolHistory(item);
  if (reviewed) return reviewed.title;
  const external = externalSubagentToolName(item);
  return external ? EXTERNAL_SUBAGENT_TITLES[external] : jobToolTitle(item);
}
