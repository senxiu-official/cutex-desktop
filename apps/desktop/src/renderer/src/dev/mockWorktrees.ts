// Mock cutex managed-worktrees-create-v1 (docs/development/managed-worktrees.md «Create and fork», «Errors»):
// one operation per requestId (a retry replays it), worktrees under <cutex home>/wt/<id> on `cutex/<slug>-<id>`.
//   ?worktreeFail            the first attempt of each requestId fails with worktree_create_failed (retryable)
//   ?worktreeFail=conflict   worktree_conflict;  ?worktreeFail=unknown  an unknown worktree_* code (raw code shown)
//   ?worktreeClean           the source folder has no uncommitted change (no dirty warning)
import type { SessionResource } from "@cutex-desktop/protocol";
import { agentFeaturesOf } from "../lib/agentFeatures";
import type { ExternalWorktreeRequest, WorktreeFilter, WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
import { longListExtra, longListHex, longListPerson, longListSlug } from "./longListsBatch1";

/** The mock repositories' committed HEAD (a full object ID, as cutex's Git status reports it). */
export const MOCK_HEAD_SHA = "6b1d8bd0c4f2a9e7135d8b0f6a2c4e9d7b1f3a5c";

interface MockWorktree { path: string; branch: string; baseSha: string }
const sessions = new Map<string, MockWorktree>();
const replays = new Map<string, { payload: string; result: unknown }>();
const failedOnce = new Set<string>();

function params(): URLSearchParams {
  return new URLSearchParams(typeof location === "undefined" ? "" : location.search);
}

export function mockWorktreeClean(): boolean {
  return params().has("worktreeClean");
}

/**
 * Check a worktree request before anything is made: the replay of an earlier success for the same requestId, or the
 * refusal the scenario asks for. Null: go on and create.
 */
export async function mockWorktreeBegin<T>(requestId: string | undefined, payload: unknown, baseSha: string): Promise<T | null> {
  await new Promise((r) => setTimeout(r, 600));
  const key = requestId ?? "";
  const body = JSON.stringify(payload);
  const earlier = key ? replays.get(key) : undefined;
  if (earlier) {
    if (earlier.payload !== body) throw new Error("request_id_conflict: the requestId was used with a different payload");
    console.info("[mock] worktree replay", key);
    return earlier.result as T;
  }
  if (baseSha !== MOCK_HEAD_SHA) throw new Error(`worktree_invalid_base: commit ${baseSha} is not in the source repository`);
  const fail = params().get("worktreeFail");
  if (fail === "conflict") throw new Error("worktree_conflict: the reserved worktree path exists with a different branch");
  if (fail === "unknown") throw new Error("worktree_quota_exceeded: this host keeps at most 40 managed worktrees");
  if (fail !== null && !failedOnce.has(key)) {
    failedOnce.add(key);
    throw Object.assign(new Error("worktree_create_failed: git worktree add exited with status 128 (retryable)"), { code: "worktree_create_failed", retryable: true });
  }
  return null;
}

export function mockWorktreeFinish(requestId: string | undefined, payload: unknown, result: unknown): void {
  if (requestId) replays.set(requestId, { payload: JSON.stringify(payload), result });
}

/** Reserve the worktree of a new session: its folder and branch, cutex's names. */
export function mockWorktreeMake(sessionId: string, sourceCwd: string, name: string, baseSha: string): MockWorktree {
  const id = Math.random().toString(36).slice(2, 8);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "agent";
  // cutex keeps managed checkouts under its own home (`<cutex home>/wt/<id>/<repository folder>`), outside the source.
  const windows = sourceCwd.includes("\\");
  const repo = sourceCwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "repo";
  const path = windows ? `C:\\Users\\sam\\.cutex\\wt\\${id}\\${repo}` : `/home/sam/.cutex/wt/${id}/${repo}`;
  const wt = { path, branch: `cutex/${slug}-${id}`, baseSha };
  sessions.set(sessionId, wt);
  return wt;
}

export function mockWorktreeOf(sessionId: string): MockWorktree | null {
  return sessions.get(sessionId) ?? null;
}

/** cutex refuses a fork into a worktree for ACP runtimes (no cwd on its fork). */
export function mockForkRuntimeRefused(source: SessionResource): boolean {
  const runtime = agentFeaturesOf(source).runtime;
  return runtime !== "codex" && runtime !== "claude";
}

// ---------- ownership (managed-worktrees-ownership-v1) ----------
//   ?worktreeOffline   every read after the first per filter fails as if the host were out of reach (rows: 离线未知)
//   ?worktreeInspect   reads answer worktree_inspection_failed

const INSTANCE = "inst-host-a-7f3c";
const external = new Map<string, WorktreeRow>();
const registrations = new Map<string, { payload: string; row: WorktreeRow }>();
const reads = new Map<string, number>();

function cannedRows(): WorktreeRow[] {
  const win = (p: string) => p;
  const row = (over: Partial<WorktreeRow> & Pick<WorktreeRow, "id" | "cutexSessionId" | "memberName" | "path">): WorktreeRow => ({
    instanceId: INSTANCE, hostId: "host-a", projectId: "desktop", ownership: "managed", availability: "present", repoId: "repo-cutex-desktop",
    repoPath: "D:\\Apps\\cutex-desktop\\.git", baseSha: MOCK_HEAD_SHA, branch: null, cwd: over.path, headSha: MOCK_HEAD_SHA, uncommittedCount: 0, ...over,
  });
  return [
    row({ id: "wt-k3m9q2", cutexSessionId: "alden", memberName: "Alden", path: win("C:\\Users\\sam\\.cutex\\wt\\k3m9q2\\cutex-desktop"), branch: "cutex/alden-k3m9q2", headSha: "9c41e0a7d2b85f36e1c4a09b7d3f2e6a8b5c1d40", uncommittedCount: 3 }),
    row({ id: "wt-ext-mika", cutexSessionId: "mika", memberName: "Mika", ownership: "external", path: "D:\\Work\\cutex-desktop-composer", branch: "feature/composer-queue", baseSha: null, headSha: "2f8d6c1b9e0a4735c6d2e8f1a0b9c3d7e5f4a612", uncommittedCount: 0 }),
    row({ id: "wt-h2v8n5", cutexSessionId: "helper", memberName: "Helper", availability: "missing", path: "C:\\Users\\sam\\.cutex\\wt\\h2v8n5\\cutex-desktop", branch: null, headSha: null, uncommittedCount: null }),
    ...longRows(row),
  ];
}

/** `?longLists=N` (dev/longListsBatch1): N worktrees in desktop — members not in the preview's roster, mostly managed. */
function longRows(row: (over: Partial<WorktreeRow> & Pick<WorktreeRow, "id" | "cutexSessionId" | "memberName" | "path">) => WorktreeRow): WorktreeRow[] {
  return Array.from({ length: longListExtra(3) }, (_, i) => {
    const id = longListHex(29, i, 6);
    const member = longListPerson(i);
    const slug = member.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const external = i % 6 === 4;
    const missing = i % 11 === 7;
    return row({
      id: `wt-ll-${id}`, cutexSessionId: `ll-${slug}`, memberName: member, ownership: external ? "external" : "managed", availability: missing ? "missing" : "present",
      path: external ? `D:\\Work\\cutex-desktop-${slug}` : `C:\\Users\\sam\\.cutex\\wt\\${id}\\cutex-desktop`, branch: missing ? null : external ? `feature/${longListSlug(i).replace(/-\d+$/, "")}` : `cutex/${slug}-${id}`,
      baseSha: external ? null : MOCK_HEAD_SHA, headSha: missing ? null : longListHex(31, i, 40), uncommittedCount: missing ? null : (i * 7) % 5 === 0 ? 0 : (i * 7) % 13,
    });
  });
}

export async function mockWorktreeRows(filter: WorktreeFilter): Promise<WorktreeRow[]> {
  await new Promise((r) => setTimeout(r, 300));
  const q = params();
  if (q.has("worktreeInspect")) throw new Error("worktree_inspection_failed: git status exited with status 128 in D:\\Work\\cutex-desktop-composer");
  const key = JSON.stringify(filter);
  const n = (reads.get(key) ?? 0) + 1;
  reads.set(key, n);
  if (q.has("worktreeOffline") && n > 1) throw new Error("fetch failed: connect ECONNREFUSED 127.0.0.1:24270");
  const created: WorktreeRow[] = [...sessions.entries()].map(([sid, wt]) => ({
    id: `wt-${wt.branch.split("-").pop()}`, instanceId: INSTANCE, hostId: "host-a", projectId: "desktop", cutexSessionId: sid, memberName: sid, ownership: "managed",
    availability: "present", repoId: "repo-cutex-desktop", repoPath: "D:\\Apps\\cutex-desktop\\.git", baseSha: wt.baseSha, branch: wt.branch, path: wt.path, cwd: wt.path, headSha: wt.baseSha, uncommittedCount: 0,
  }));
  const all = [...cannedRows(), ...created, ...external.values()];
  return "projectId" in filter ? all.filter((r) => r.projectId === filter.projectId) : all.filter((r) => r.cutexSessionId === filter.cutexSessionId);
}

export async function mockRegisterExternalWorktree(request: ExternalWorktreeRequest, memberName: string): Promise<WorktreeRow> {
  await new Promise((r) => setTimeout(r, 400));
  const payload = JSON.stringify({ cutexSessionId: request.cutexSessionId, path: request.path });
  const earlier = registrations.get(request.requestId);
  if (earlier) {
    if (earlier.payload !== payload) throw new Error("idempotency_conflict: the requestId was used with a different payload");
    return earlier.row;
  }
  if (/notgit/i.test(request.path)) throw new Error("worktree_not_git: no Git checkout contains the path");
  if ((await mockWorktreeRows({ cutexSessionId: request.cutexSessionId })).length) throw new Error("worktree_conflict: the session is already bound to a different checkout");
  const row: WorktreeRow = {
    id: `wt-ext-${request.requestId.slice(0, 6)}`, instanceId: INSTANCE, hostId: "host-a", projectId: "desktop", cutexSessionId: request.cutexSessionId, memberName,
    ownership: "external", availability: "present", repoId: "repo-cutex-desktop", repoPath: "D:\\Apps\\cutex-desktop\\.git", baseSha: null, branch: "main", path: request.path, cwd: request.path, headSha: MOCK_HEAD_SHA, uncommittedCount: 1,
  };
  external.set(row.id, row);
  registrations.set(request.requestId, { payload, row });
  return row;
}
