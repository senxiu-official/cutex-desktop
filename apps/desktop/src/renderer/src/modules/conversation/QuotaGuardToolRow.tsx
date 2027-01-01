import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { ICONS } from "@cutex-desktop/ui-icons";
import { scopeHosts } from "../../../../shared/hosts";
import { QUOTA_GUARD_FEATURE, QUOTA_GUARD_RANGE } from "../../../../shared/quotaGuard";
import { PlainToolRow } from "../../components/PlainToolRow";
import { useI18n, type MessageKey } from "../../i18n";
import { actionFailureText, historyActionFailure } from "../../lib/actionFailure";
import { runtimeOf } from "../../lib/agentList";
import { openAgentPage } from "../../lib/agentPage";
import { resolveId } from "../../lib/shortIds";
import { taskRowOutcome } from "../../lib/taskRows";
import type { RawItem } from "../../lib/timeline";
import { quotaGuardToolTitle } from "../../lib/toolHistoryTitle";
import { isRunning } from "../../lib/workGroups";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { focusOf } from "../../store/selectors";
import type { AppState } from "../../store/types";
import { useTimelineContext } from "../timelineItemsView";

function receiptStatus(receipt: Record<string, unknown>, guard: Record<string, unknown>): MessageKey {
  const trip = record(guard.trip);
  if (receipt.releasePending === true || trip?.releasePending === "clear" || trip?.releasePending === "resumeNow") return "quotaGuard.tool.releasePending";
  if (receipt.resumed === true) return "quotaGuard.tool.released";
  if (trip?.state === "paused") return "quotaGuard.tool.paused";
  if (trip?.state === "placing") return "quotaGuard.tool.placing";
  if (trip?.state === "overridden") return "quotaGuard.tool.overridden";
  if (guard.trip === null) {
    if (guard.supported === false) return "quotaGuard.status.unsupported";
    if (guard.enabled === false) return "quotaGuard.status.off";
    if (guard.enabled === true) return "quotaGuard.status.watching";
  }
  return "quotaGuard.tool.unknown";
}

function receiptMember(state: AppState, hostId: string, target: string, receiptName: string) {
  const sidebar = sidebarOf(state, hostId);
  if (!sidebar) return null;
  const exact = sidebar.active.find(agent => agent.cutexSessionId === target);
  if (exact) return exact;
  if (!target.startsWith("cutex.") || !receiptName || sidebar.partial) return null;
  const id = resolveId(target, [...sidebar.active, ...sidebar.retired].map(agent => agent.cutexSessionId));
  return sidebar.active.find(agent => agent.cutexSessionId === id && agent.displayName === receiptName) ?? null;
}

function rulesDestination(state: AppState, hostId: string, target: string, name: string): string | null {
  if (!featuresOf(state, hostId).has(QUOTA_GUARD_FEATURE)) return null;
  const focus = hostId === focusOf(state);
  if (!focus && !scopeHosts(state.hosts).includes(hostId)) return null;
  const daemon = focus ? state.daemon : state.hosts?.hosts.find(host => host.id === hostId)?.conn?.daemon;
  if (daemon?.kind !== "connected") return null;
  const member = receiptMember(state, hostId, target, name);
  return member && member.lifecycle !== "retired" && runtimeOf(member) === "claude" ? member.cutexSessionId : null;
}

export function QuotaGuardToolRow({ item }: { item: RawItem }) {
  const { hostId } = useTimelineContext();
  const { t } = useI18n();
  const { action } = toolArgs(item);
  const key = quotaGuardToolTitle(action);
  const running = isRunning(item);
  const outcome = running ? null : taskRowOutcome(item);
  const feedback = historyActionFailure(item, outcome);
  const receipt = !running && !outcome ? toolResult(item) : null;
  const guard = receipt?.ok === true ? record(receipt.quotaGuard) : null;
  const target = guard && typeof receipt?.target === "string" && receipt.target && receipt.target === guard.cutexSessionId ? receipt.target : "";
  const name = target && typeof receipt?.name === "string" && receipt.name.length <= 160 && !/[\u0000-\u001f\u007f]/.test(receipt.name) ? receipt.name.trim() : "";
  const destination = useApp(state => target ? rulesDestination(state, hostId, target, name) : null);
  const threshold = guard?.usedPercent;
  const thresholdText = guard?.enabled === true && typeof threshold === "number" && Number.isInteger(threshold) && threshold >= QUOTA_GUARD_RANGE[0] && threshold <= QUOTA_GUARD_RANGE[1]
    ? t("quotaGuard.tool.threshold", { n: threshold }) : null;
  const count = receipt?.ok === true && action === "get" && Array.isArray(receipt.agents) ? receipt.agents.length : null;
  const status = feedback.reason ? actionFailureText(t, feedback)
    : count !== null ? t("quotaGuard.tool.count", { n: count })
      : guard && receipt ? t(receiptStatus(receipt, guard))
        : running || outcome ? null : t("quotaGuard.tool.unknown");
  const detail = [name, thresholdText, status].filter(Boolean).join(" · ");
  const openRules = () => {
    const sessionId = rulesDestination(useApp.getState(), hostId, target, name);
    if (sessionId) void openAgentPage(hostId, sessionId, "rules");
  };
  // PlainToolRow may show an error line or copy output. Give it only lifecycle fields and the projected receipt.
  const safeItem: RawItem = { type: item.type, id: item.id, status: feedback.status, durationMs: item.durationMs };
  return <PlainToolRow item={safeItem} presentation={{
    kind: "quotaGuard", key, icon: ICONS.secure, detail,
    outcome: feedback.outcome,
    details: <div className="space-y-1 text-subtle">
      {detail && <p>{detail}</p>}
      {destination && <button type="button" className="text-accent hover:underline" onClick={openRules}>{t("quotaGuard.tool.openRules")}</button>}
    </div>,
  }} />;
}
