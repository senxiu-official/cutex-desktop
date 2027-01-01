// 新建项目 with a new Director made on the same page (owner 2026-12-09 decision 3; onboarding adaptation A, 2026-12-18):
// the Director's account and model are picked in the project form, then the project, the agent, the assignment and the
// start run as one sequence (lib/newAgentSteps). Pure parts, unit-tested (test/newProjectDirector.test.ts).
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ProfileItem } from "../../../../shared/ipc";
import { orderProfiles, profileProblems } from "../../lib/profileCards";
import { cachedProfileList, loadProfileList, onProfileListChange, type ProfileList } from "../../lib/profileSnapshot";
import { isClaudeProfile } from "../../lib/newAgentClaude";
import { profileRuntimeAvailable } from "../../lib/profileKind";
import { startModelOf } from "../../lib/profileStartModel";
import { runNewAgentSteps, type NewAgentProgress } from "../../lib/newAgentSteps";

/** Director choice in the 新建 form: none, a new agent made here, or an existing agent id. */
export const DIRECTOR_NONE = "";
export const DIRECTOR_NEW = "__new_director__";

export function initialDirector(optional: boolean): string {
  return optional ? DIRECTOR_NEW : DIRECTOR_NONE;
}

/**
 * An account a new Director can run on now: signed in / with a key, Claude only where the host creates Claude agents, and
 * an ACP runtime (DSH, Kimi, Gemini …) only where the host has it installed (the 新建智能体 page's same check).
 */
export interface DirectorAccounts {
  ready: ProfileItem[];
  /** Accounts on the host that cannot be picked, and why (shown as disabled options). */
  blocked: { profile: ProfileItem; why: "login" | "key" | "claude" | "runtime" }[];
}

export function directorAccounts(list: ProfileList | null, claudeOk: boolean, features: ReadonlySet<string>): DirectorAccounts | null {
  if (!list) return null;
  const ready: ProfileItem[] = [];
  const blocked: DirectorAccounts["blocked"] = [];
  for (const p of orderProfiles(list)) {
    const problems = profileProblems(p, undefined);
    if (problems.includes("notLoggedIn")) blocked.push({ profile: p, why: "login" });
    else if (problems.includes("keyMissing")) blocked.push({ profile: p, why: "key" });
    else if (isClaudeProfile(p) && !claudeOk) blocked.push({ profile: p, why: "claude" });
    else if (!profileRuntimeAvailable(p, features)) blocked.push({ profile: p, why: "runtime" });
    else ready.push(p);
  }
  return { ready, blocked };
}

/** The account the form uses: the picked one while it can still run, else the first that can (the default comes first). */
export function pickedAccount(accounts: DirectorAccounts | null, picked: string | null): ProfileItem | null {
  if (!accounts) return null;
  return accounts.ready.find((p) => p.name === picked) ?? accounts.ready[0] ?? null;
}

/**
 * The model the create request names: none when the owner kept the account's own (its default variant's or the
 * Profile's model), the picked one otherwise. An account without a model must get one (`needsModel`).
 */
export function directorModel(account: ProfileItem | null, picked: string): { send: string | null; needsModel: boolean } {
  const own = account ? startModelOf(account) : null;
  const chosen = picked.trim();
  if (!chosen) return { send: null, needsModel: !!account && !own };
  return { send: chosen === own ? null : chosen, needsModel: false };
}

/** The new Director's name: the owner's, else the suggested one (「<project> <director term>」, from the copy). */
export function directorName(typed: string, suggested: string): string {
  return (typed.trim() || suggested.trim()).slice(0, 64);
}

export interface NewDirectorDraft {
  /** The picked account's name; null = the first that can run. */
  account: string | null;
  /** The picked model; "" = the account's own. */
  model: string;
  /** The typed name; "" = the suggested one. */
  name: string;
  /**
   * 第一项任务 (owner 2026-12-09 P0-1, desktop version): optional; sent as the Director's first message once the project
   * and the Director exist. A backend one-shot create (P1-6) replaces the sequence later.
   */
  task: string;
}

/** The host's accounts as a new Director can use them (cached list, read again on this host). */
export function useDirectorAccounts(hostId: string, claudeOk: boolean, features: ReadonlySet<string>, wanted: boolean): DirectorAccounts | null {
  const list = useSyncExternalStore(onProfileListChange, () => cachedProfileList(hostId));
  useEffect(() => {
    if (wanted) void loadProfileList(hostId).catch(() => {});
  }, [hostId, wanted]);
  return useMemo(() => directorAccounts(list, claudeOk, features), [list, claudeOk, features]);
}


/** What the Director sequence needs from the form's host (its own api, never the focus proxy). */
export interface DirectorIo {
  createAgent(request: { name: string; projectId: string; profile: string; start: boolean; launch?: { model: string } }): Promise<{ cutexSessionId: string }>;
  sidebar(): Promise<{ projects?: { projects: { project_id: string; authority_epoch?: number; project_revision?: number }[] } | null }>;
  /** Refreshes the store's copy of the host (the sidebar, the project page). */
  refreshStore(): Promise<unknown>;
  projectMutation(project: string, expected: { authorityEpoch: number; projectRevision: number }, mutation: { kind: "assign_director"; cutex_session_id: string }): Promise<unknown>;
  /** Starts the agent (tracked runtime action). */
  online(agent: string): Promise<unknown>;
  /** Sends the first task to this host's Director (a stable message id: a retry never sends it twice). */
  submit(agent: string, text: string): Promise<unknown>;
}

/**
 * The new Director after its project exists: created stopped in the project, made Director (CAS from a fresh read of
 * this host), then started, so its runtime gets the Director tools (lib/newAgentSteps), then the optional first task.
 * `progress` resumes a retry.
 */
export async function runDirectorSteps(io: DirectorIo, req: { projectId: string; name: string; profile: string; model: string | null; task?: string }, progress: NewAgentProgress, onProgress: (p: NewAgentProgress) => void): Promise<string> {
  let fresh: Awaited<ReturnType<DirectorIo["sidebar"]>> | null = null;
  return runNewAgentSteps(
    {
      create: async (start) => (await io.createAgent({ name: req.name, projectId: req.projectId, profile: req.profile, start, ...(req.model ? { launch: { model: req.model } } : {}) })).cutexSessionId,
      refresh: async () => {
        [fresh] = await Promise.all([io.sidebar(), io.refreshStore()]);
      },
      assignDirector: async (agent) => {
        const summary = fresh?.projects?.projects.find((p) => p.project_id === req.projectId);
        await io.projectMutation(req.projectId, { authorityEpoch: summary?.authority_epoch ?? 0, projectRevision: summary?.project_revision ?? 0 }, { kind: "assign_director", cutex_session_id: agent });
      },
      start: async (agent) => {
        await io.online(agent);
      },
      submit: async (agent, text) => {
        await io.submit(agent, text);
      },
    },
    { start: true, director: true, message: req.task?.trim() ?? "" },
    progress,
    onProgress,
  );
}
