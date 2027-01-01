// 新建项目 › 成员 (owner 2026-12-09 P0-1 step 4; 0.3.0 plan batch B): members made or added on the same page as the
// project and its Director. After the project (and a new Director) exist, each row runs in order: a new member is
// created stopped in the project and started (lib/newAgentSteps, the 新建智能体 page's sequence); an existing agent in
// no project is added (`add_member`, fenced by a fresh read of the project; already a member there counts as added). The Director's first task goes after all
// rows, so the Director can hand work to them at once. Each row keeps what already exists: a retry does only the rest.
// Pure parts, unit-tested (test/newProjectMembers.test.ts).
import type { ProfileItem } from "../../../../shared/ipc";
import { NewAgentStepError, NO_PROGRESS, runNewAgentSteps, type NewAgentProgress, type NewAgentStep } from "../../lib/newAgentSteps";
import { directorModel, pickedAccount, type DirectorAccounts } from "./newDirector";

export type MemberDraft =
  /** A new agent made here: name ("" = the suggested one), account (null = the first that can run), model ("" = its own). */
  | { key: string; kind: "new"; name: string; account: string | null; model: string }
  /** An agent in no project, added as a member. */
  | { key: string; kind: "existing"; agent: string; label?: string };

/** Per row key: a new member's steps, or an existing agent added. */
export type MembersMade = Readonly<Record<string, NewAgentProgress | { added: true }>>;

export const isAdded = (made: MembersMade[string] | undefined): made is { added: true } => !!made && "added" in made;
/** The row exists on the host (made or added): its fields lock. */
export function rowMade(made: MembersMade[string] | undefined): boolean {
  return isAdded(made) || !!made?.agent;
}

/** The name a new member is created with: the owner's, else the suggested one. */
export function memberName(row: Extract<MemberDraft, { kind: "new" }>, suggested: string): string {
  return (row.name.trim() || suggested.trim()).slice(0, 64);
}

export interface MemberProblem {
  /** 1-based, as the rows are numbered on the page. */
  n: number;
  kind: "account" | "model" | "agent" | "sameName";
  account?: string;
}

/**
 * Why the rows cannot be created yet (the first one is the create button's reason). `suggested`: a row's suggested name
 * by its number; `taken`: names already used on the page (the Director's, new or existing); `agentName`: an existing
 * agent's name. Every row's name counts — an existing agent joins with its own, a row already made keeps its — so two
 * agents with one name are caught here, not by cutex (`require_name_scope_available`) once the project is half made
 * (review P3-2).
 */
export function memberProblems(rows: readonly MemberDraft[], accounts: DirectorAccounts | null, made: MembersMade, suggested: (n: number) => string, taken: readonly string[], agentName: (agent: string) => string | null = () => null): MemberProblem[] {
  const problems: MemberProblem[] = [];
  const key = (name: string) => name.trim().toLowerCase();
  const seen = new Set(taken.map(key).filter(Boolean));
  rows.forEach((row, index) => {
    const n = index + 1;
    const done = rowMade(made[row.key]);
    if (row.kind === "existing") {
      if (!row.agent) {
        if (!done) problems.push({ n, kind: "agent" });
        return;
      }
      const name = key(agentName(row.agent) ?? "");
      if (!name) return;
      if (!done && seen.has(name)) problems.push({ n, kind: "sameName" });
      seen.add(name);
      return;
    }
    const name = key(memberName(row, suggested(n)));
    if (!done) {
      const account = pickedAccount(accounts, row.account);
      if (!account) problems.push({ n, kind: "account" });
      else if (directorModel(account, row.model).needsModel) problems.push({ n, kind: "model", account: account.name });
      if (seen.has(name)) problems.push({ n, kind: "sameName" });
    }
    seen.add(name);
  });
  return problems;
}

/** A row failed; earlier rows (and what this row already made) stay. */
export class MemberStepError extends Error {
  constructor(
    readonly n: number,
    readonly step: NewAgentStep | "add",
    readonly cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "MemberStepError";
  }
}

/** What the member rows need from the form's host (its own api, never the focus proxy). */
export interface MemberIo {
  createAgent(request: { name: string; projectId: string; profile: string; start: boolean; launch?: { model: string } }, row: string): Promise<{ cutexSessionId: string }>;
  sidebar(): Promise<{
    projects?: { projects: { project_id: string; authority_epoch?: number; project_revision?: number }[]; available_agents?: { cutex_session_id: string; current_project_id: string | null }[] } | null;
    hostRows?: Readonly<Record<string, { projectId?: string | null }>>;
  }>;
  refreshStore(): Promise<unknown>;
  projectMutation(project: string, expected: { authorityEpoch: number; projectRevision: number }, mutation: { kind: "add_member"; cutex_session_id: string }): Promise<unknown>;
  online(agent: string): Promise<unknown>;
}

/** Whether a fresh read shows `agent` in `projectId` (its host row, or the projects' agent list). */
export function memberOf(snapshot: Awaited<ReturnType<MemberIo["sidebar"]>>, agent: string, projectId: string): boolean {
  return snapshot.hostRows?.[agent]?.projectId === projectId
    || !!snapshot.projects?.available_agents?.some((a) => a.cutex_session_id === agent && a.current_project_id === projectId);
}

/** Runs the rows not yet done, in page order. `made` resumes a retry; `onMade` keeps each step as it lands. */
export async function runMemberSteps(
  io: MemberIo,
  req: { projectId: string; rows: readonly MemberDraft[]; accounts: DirectorAccounts | null; suggested: (n: number) => string },
  made: MembersMade,
  onMade: (next: MembersMade) => void,
): Promise<MembersMade> {
  let current = made;
  const keep = (key: string, value: MembersMade[string]) => {
    current = { ...current, [key]: value };
    onMade(current);
  };
  for (const [index, row] of req.rows.entries()) {
    const n = index + 1;
    const done = current[row.key];
    if (row.kind === "existing") {
      if (isAdded(done)) continue;
      try {
        const snapshot = await io.sidebar();
        // An earlier attempt may have added it with the answer lost (a relay): already a member here is done (review P3-1;
        // a new action id would only hear agent_already_project_member).
        if (!memberOf(snapshot, row.agent, req.projectId)) {
          const summary = snapshot.projects?.projects.find((p) => p.project_id === req.projectId);
          await io.projectMutation(req.projectId, { authorityEpoch: summary?.authority_epoch ?? 0, projectRevision: summary?.project_revision ?? 0 }, { kind: "add_member", cutex_session_id: row.agent });
        }
      } catch (e) {
        throw new MemberStepError(n, "add", e);
      }
      keep(row.key, { added: true });
      continue;
    }
    const progress = done && !isAdded(done) ? done : NO_PROGRESS;
    if (progress.agent && progress.started) continue;
    const account: ProfileItem | null = pickedAccount(req.accounts, row.account);
    if (!progress.agent && !account) throw new MemberStepError(n, "create", new Error("no account"));
    const model = account ? directorModel(account, row.model).send : null;
    try {
      await runNewAgentSteps(
        {
          create: async (start) => (await io.createAgent({ name: memberName(row, req.suggested(n)), projectId: req.projectId, profile: account!.name, start, ...(model ? { launch: { model } } : {}) }, row.key)).cutexSessionId,
          refresh: async () => { await io.refreshStore(); },
          assignDirector: async () => { throw new Error("a member is never made Director here"); },
          start: async (agent) => { await io.online(agent); },
        },
        { start: true, director: false },
        progress,
        (p) => keep(row.key, p),
      );
    } catch (e) {
      throw e instanceof NewAgentStepError ? new MemberStepError(n, e.step, e.cause) : new MemberStepError(n, "create", e);
    }
  }
  return current;
}
