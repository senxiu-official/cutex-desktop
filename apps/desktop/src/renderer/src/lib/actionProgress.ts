import { useEffect, useState } from "react";
import { create } from "zustand";
import type { useI18n } from "../i18n";

type Phase = "agents.state.archiving" | "info.saving" | "projects.refreshingBasics" | "reply.preparingRevert" | "reply.reverting" | "reply.reloadingHistory";
type Pending = { phase: Phase; since: number };
const usePending = create<Record<string, Pending>>(() => ({}));

export const historyKey = (host: string, session: string) => JSON.stringify(["revert", host, session]);
export const archiveKey = (host: string, project: string) => JSON.stringify(["archive", host, project]);
export const basicsKey = (host: string, project: string) => JSON.stringify(["presentation", host, project]);

// Claim before the first await, including across mounted panes. A duplicate never queues a second write.
export async function runOnce(key: string, phase: Phase, action: (advance: (next: Phase) => void) => Promise<void>) {
  if (usePending.getState()[key]) return;
  const since = Date.now();
  const advance = (next: Phase) => usePending.setState({ [key]: { phase: next, since } });
  advance(phase);
  try {
    await action(advance);
  } finally {
    const next = { ...usePending.getState() };
    delete next[key];
    usePending.setState(next, true);
  }
}

export function useActionLabel(key: string, t: ReturnType<typeof useI18n>["t"]) {
  const active = usePending(state => state[key]);
  return useTimedLabel(active?.since, active && t(active.phase), t);
}

export function useTimedLabel(since: number | undefined, label: string | undefined, t: ReturnType<typeof useI18n>["t"]) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (since === undefined) return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [since]);
  if (since === undefined || !label) return null;
  const seconds = Math.floor((Date.now() - since) / 1000);
  return seconds < 2 ? label : t("common.actionElapsed", { label, seconds });
}
