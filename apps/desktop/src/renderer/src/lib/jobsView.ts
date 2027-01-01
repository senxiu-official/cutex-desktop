// React hooks for the 作业 (Job Service jobs) components (kept out of components/*.tsx for Fast Refresh).
import { useEffect, useMemo } from "react";
import { withCode } from "./unknownCode";
import { useI18n, type MessageKey } from "../i18n";
import { useApp } from "../store";
import { agentJobs, JOB_SERVICE_FEATURE, jobOperations, type AgentJobs, type JobStatus } from "./jobs";
import { hostJobIndex, refreshAgentJobs, refreshAllJobs, refreshHostJobs, useHostJobs, useJobs } from "./jobStore";
import { useConvFeatures, useConvHost } from "./conversationScope";
import { hostKey } from "./hostKeys";
import { JOB_SERVICE_COMPONENT } from "./componentCard";
import { useComponentUsable } from "./componentView";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { useOwnerDocument } from "./ownerContext";
import { settle } from "./resumeGate";

/** Poll while something runs, slower otherwise; never while the window is hidden. */
const FAST_MS = 10_000;
const SLOW_MS = 30_000;

/** The focus host serves jobs: the capability and a usable job-service component (lib/componentCard componentUsable). */
export function useJobsEnabled(active = true): boolean {
  const capable = useApp((s) => s.features.has(JOB_SERVICE_FEATURE));
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const usable = useComponentUsable(focus, JOB_SERVICE_COMPONENT, capable && active);
  return capable && usable && active;
}

function usePoll(run: () => void, enabled: boolean, fast: boolean, key: string) {
  const doc = useOwnerDocument();
  useEffect(() => {
    if (!enabled) return;
    run();
    const id = setInterval(() => {
      if (!doc.hidden) run();
    }, fast ? FAST_MS : SLOW_MS);
    // Coming back: after the first frame (lib/resumeGate).
    const onVisible = () => !doc.hidden && settle(`jobs:${key}`, run);
    doc.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      doc.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, fast, key]);
}

const NONE: AgentJobs = { open: [], finished: [], finishedTotal: 0 };

/** An agent's jobs (capsule / status row), polled while `active` (the category is placed somewhere). */
export function useAgentJobs(sessionId: string, active: boolean) {
  const hostId = useConvHost();
  const focus = useApp(state => state.hosts?.active ?? LOCAL_HOST_ID);
  const own = hostId === focus;
  const capable = useConvFeatures().has(JOB_SERVICE_FEATURE);
  const enabled = useComponentUsable(hostId, JOB_SERVICE_COMPONENT, capable && active) && capable && active;
  const byId = useJobs(state => own ? state.byId : null);
  const caps = useJobs(state => own ? state.caps : null);
  const error = useJobs(state => own ? state.error : null);
  const other = useHostJobs(state => own ? undefined : state.byHost[hostId]);
  const data = useMemo(() => {
    if (!enabled) return NONE;
    return agentJobs(byId ?? hostJobIndex(other), sessionId);
  }, [enabled, byId, other, sessionId]);
  const poll = own ? () => void refreshAgentJobs(sessionId) : () => void refreshHostJobs(hostId, sessionId);
  usePoll(poll, enabled, data.open.length > 0, `${own}:${hostKey(hostId, sessionId)}`);
  return { ...data, hostId, ops: jobOperations(own ? caps : other?.caps), error: own ? error : other?.error };
}

export type AgentJobView = ReturnType<typeof useAgentJobs>;

/** The 作业 page's list, polled while the page is open. */
export function useAllJobs(active = true) {
  const enabled = useJobsEnabled(active);
  const byId = useJobs((s) => s.byId);
  const allIds = useJobs((s) => s.allIds);
  const running = useMemo(() => Object.values(byId).some((j) => j.state === "running" || j.state === "launch_pending"), [byId]);
  usePoll(() => void refreshAllJobs(), enabled, running, "all");
  return { enabled, byId, allIds };
}

/** The status word: "运行中", "退出码 2", or the raw state for an unknown one. */
export function useJobWord(): (status: JobStatus) => string {
  const { t } = useI18n();
  return (status) => {
    const words = t(`jobs.status.${status.key}` as MessageKey, { code: status.exitCode ?? "", state: status.raw });
    // A state a newer Job Service sent: 「未确认（state）」 on the line, not only in the hover (owner 2026-12-06).
    return status.unrecognized && status.raw ? withCode(t, words, status.raw) : words;
  };
}
