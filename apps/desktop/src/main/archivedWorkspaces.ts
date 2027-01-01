import type { CutexClient } from "@cutex-desktop/cutex-client";
import type { ArchivedWorkspaceDetail, ArchivedWorkspacePage, ArchivedWorkspaceScan, ArchivedWorkspacesApi } from "../shared/archivedWorkspaces";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A project ID only (cutex resolves the path from the archive record): no separators, controls or traversal. */
function projectId(input: unknown): string {
  if (typeof input !== "string" || !input || input.length > 256 || /[\\/\x00-\x1f\x7f]/.test(input) || input === "." || input === "..") throw new Error("invalid archived workspace project id");
  return input;
}
function scanId(input: unknown): string {
  if (typeof input !== "string" || !UUID.test(input)) throw new Error("invalid archived workspace scan id");
  return input;
}
function page(input: unknown): { limit?: string; after?: string } {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((k) => k !== "limit" && k !== "after")) throw new Error("invalid archived workspace query");
  const { limit, after } = input as { limit?: unknown; after?: unknown };
  if (limit !== undefined && (!Number.isSafeInteger(limit) || (limit as number) < 1 || (limit as number) > 200)) throw new Error("invalid archived workspace limit");
  return { ...(limit === undefined ? {} : { limit: String(limit) }), ...(after === undefined ? {} : { after: projectId(after) }) };
}
/** Fixed routes only; the scan routes are sent once (cutex joins a running scan). */
export function archivedWorkspacesApi(client: Pick<CutexClient, "request">): ArchivedWorkspacesApi {
  const base = "/v2/storage/archived-workspaces";
  return {
    archivedWorkspaces(query) {
      return client.request<ArchivedWorkspacePage>("GET", base, { query: page(query) });
    },
    archivedWorkspace(id) {
      return client.request<ArchivedWorkspaceDetail>("GET", `${base}/${encodeURIComponent(projectId(id))}`);
    },
    archivedWorkspaceScan(id) {
      return client.request<{ scan: ArchivedWorkspaceScan }>("POST", `${base}/${encodeURIComponent(projectId(id))}/scan`, { body: {} });
    },
    archivedWorkspaceCancelScan(id, scan) {
      return client.request<{ scan: ArchivedWorkspaceScan }>("DELETE", `${base}/${encodeURIComponent(projectId(id))}/scan/${scanId(scan)}`);
    },
  };
}
