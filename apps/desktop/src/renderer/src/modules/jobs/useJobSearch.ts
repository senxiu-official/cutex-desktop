import { useEffect, useRef, useState } from "react";
import type { JobRow, JobServiceCapabilities } from "../../../../shared/ipc";
import { apiFor } from "../../bridge";
import { captureHostAction, onHostReset } from "../../lib/hostSwitch";
import { mergeJobs } from "../../lib/jobs";

type SearchMode = "local" | "ids" | "text";
export function searchMode(caps: JobServiceCapabilities | null | undefined): SearchMode {
  const fields = caps?.listSearchFields;
  if (Array.isArray(fields) && ["command", "cwd", "remoteName"].every((field) => fields.includes(field))) return "text";
  return Array.isArray(caps?.humanOperations) && caps.humanOperations.includes("list") ? "ids" : "local";
}

export interface SearchHost {
  hostId: string;
  mode: SearchMode;
  waiters: boolean;
}
interface Page {
  rows: Record<string, JobRow>;
  cursor: string | null;
  pending: boolean;
  error?: string;
  local?: boolean;
}
type Pages = Map<string, Page>;

/** A search owns its cursors, separately from the unfiltered activity poll.
 * A host reset or a new query retires even replies from a previous page. */
export function useJobSearch(query: string, hosts: SearchHost[]) {
  const [epoch, setEpoch] = useState(0);
  const signature = JSON.stringify([query, hosts, epoch]);
  const [result, setResult] = useState<{ signature: string; pages: Pages }>();
  const more = useRef<() => void>(() => {});
  useEffect(() => {
    setResult(undefined);
    const [text, routes] = JSON.parse(signature) as [string, SearchHost[]];
    if (!text || routes.length === 0) return;
    let live = true;
    const pages: Pages = new Map();
    const localOnly = new TextEncoder().encode(text).length > 256;
    const publish = () => setResult({ signature, pages: new Map(pages) });
    const reset = onHostReset((id) => {
      if (routes.some((r) => r.hostId === id)) {
        live = false;
        setEpoch((value) => value + 1);
      }
    });
    async function read({ hostId, waiters, mode }: SearchHost, append: boolean) {
      const previous = pages.get(hostId);
      if (!live || previous?.pending || previous?.local || (append && !previous?.cursor && !previous?.error)) return;
      const rows = previous?.rows ?? {};
      const cursor = append ? previous?.cursor ?? null : null;
      if (localOnly || mode === "local") {
        pages.set(hostId, { rows, cursor: null, pending: false, local: true });
        publish();
        return;
      }
      const current = captureHostAction(hostId);
      pages.set(hostId, { rows, cursor, pending: true });
      publish();
      try {
        const reply = await apiFor(hostId).jobs({ query: text, cursor, limit: 50, ...(waiters ? { includeWaiters: true } : {}) });
        if (!live || !current()) return;
        if (reply.ok) {
          pages.set(hostId, {
            rows: mergeJobs(append ? rows : {}, reply.value.data),
            cursor: reply.value.nextCursor,
            pending: false,
          });
        } else if (reply.code === "job_service_operation_unsupported") {
          pages.set(hostId, { rows, cursor: null, pending: false, local: true });
        } else {
          pages.set(hostId, { rows, cursor, pending: false, error: reply.message || reply.code });
        }
      } catch {
        if (!live || !current()) return;
        pages.set(hostId, { rows, cursor, pending: false, error: "job_service_unavailable" });
      }
      publish();
    }
    const timer = setTimeout(() => {
      for (const host of routes) void read(host, false);
    }, 250);
    more.current = () => {
      const retry = [...pages.values()].some((page) => page.error);
      for (const host of routes) if (!retry || pages.get(host.hostId)?.error) void read(host, true);
    };
    return () => {
      live = false;
      reset();
      clearTimeout(timer);
      more.current = () => {};
    };
  }, [signature]);

  const pages = signature === result?.signature ? result.pages : new Map<string, Page>();
  const pending = !!query && hosts.some(({ hostId }) => !pages.has(hostId) || pages.get(hostId)?.pending);
  const hasMore = [...pages.values()].some((p) => !!p.cursor);
  return { pages, pending, hasMore, more: () => more.current() };
}
