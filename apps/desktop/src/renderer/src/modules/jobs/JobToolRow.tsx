import { Icon } from "@cutex-desktop/ui-icons";
import { scopeHosts, LOCAL_HOST_ID } from "../../../../shared/hosts";
import { PlainToolRow } from "../../components/PlainToolRow";
import { JobToolFailureRow } from "../../components/JobToolFailureRow";
import { SelectionActions } from "../../components/SelectionActions";
import { useI18n } from "../../i18n";
import { componentUsable, JOB_SERVICE_COMPONENT } from "../../lib/componentCard";
import { useComponentStore } from "../../lib/componentStore";
import { useComponentUsable } from "../../lib/componentView";
import { useConvHost } from "../../lib/conversationScope";
import { EVENT_ICONS } from "../../lib/eventIcons";
import { hostDaemon, hostData } from "../../lib/hostScope";
import { JOB_SERVICE_FEATURE, shortJobId } from "../../lib/jobs";
import { useJobWord } from "../../lib/jobsView";
import type { RawItem } from "../../lib/timeline";
import { useApp } from "../../store";
import { services } from "../app";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { jobToolCall } from "./jobToolCall";

const RECEIPT_WORDS = {
  accepted: "jobs.tool.receipt.accepted",
  prepared: "jobs.tool.receipt.prepared",
  unconfirmed: "jobs.tool.receipt.unconfirmed",
} as const;

function reachableJobs(state: ReturnType<typeof useApp.getState>, hostId: string) {
  if (state.hosts ? !scopeHosts(state.hosts).includes(hostId) : hostId !== LOCAL_HOST_ID) return null;
  const data = hostData(state, hostId);
  const connected = data?.focus ? data.daemon.kind === "connected" : hostDaemon(state, hostId)?.kind === "connected";
  return connected && data?.featuresKnown && data.features.has(JOB_SERVICE_FEATURE) ? data : null;
}

function JobToolLink({ jobId }: { jobId: string }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const reachable = useApp((s) => !!reachableJobs(s, hostId));
  const usable = useComponentUsable(hostId, JOB_SERVICE_COMPONENT, reachable);
  const label = shortJobId(jobId);
  if (!reachable || !usable) return <span>{label}</span>;

  function open() {
    const data = reachableJobs(useApp.getState(), hostId);
    if (data && componentUsable(data.features, useComponentStore.getState().byHost[hostId]?.list, JOB_SERVICE_COMPONENT)) {
      services.ui.openPage("jobs.page", { hostId, jobId });
    }
  }

  return (
    <button type="button" onClick={open} aria-label={t("jobs.completion.open")}
      className="inline-flex items-center gap-0.5 rounded-sm text-accent hover:underline">
      {label}<Icon name="forward" size="xs" />
    </button>
  );
}

function OriginalToolDetails({ item }: { item: RawItem }) {
  return <SelectionActions as="pre" className="selectable max-h-72 overflow-auto rounded-md bg-surface p-2 font-mono text-caption/[inherit] whitespace-pre-wrap text-muted">{JSON.stringify(item, null, 2)}</SelectionActions>;
}

export function JobToolRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const jobWord = useJobWord();
  const call = jobToolCall(item);
  if (!call) return <TimelineRowFallback />;
  if (call.failure) return <JobToolFailureRow item={item} outcome={call.failure} />;
  const summary = [
    call.receipt && t(RECEIPT_WORDS[call.receipt]),
    call.status && jobWord(call.status),
    call.stream,
  ].filter(Boolean).join(" · ");

  return (
    <PlainToolRow item={item} presentation={{
      kind: "job",
      key: call.title,
      icon: EVENT_ICONS.task,
      detail: [summary, call.jobId].filter(Boolean).join(" · "),
      detailNode: call.jobId ? <>{summary && <>{summary} · </>}<JobToolLink jobId={call.jobId} /></> : undefined,
      details: <OriginalToolDetails item={item} />,
      hideCollapsedError: true,
    }} />
  );
}
