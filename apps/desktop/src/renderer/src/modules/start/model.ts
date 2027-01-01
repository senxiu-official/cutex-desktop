// 开始使用 (onboarding v3): which of the three steps is open, from what the app knows — the focus host's connection,
// its Profiles — and what the owner picked on the card. Pure (test/startModel.test.ts).
import { APP_NAME } from "../../../../shared/brand";
import type { DaemonState, ProfileItem, SidebarSnapshot } from "../../../../shared/ipc";
import { orderProfiles, profileProblems } from "../../lib/profileCards";

/** The focus host as step 1 sees it. */
export type HostStage =
  /** No host configured at all (macOS without a local cutex). */
  | "noHost"
  /** This computer: cutex not installed / installed but not running (daemon `setup`). */
  | "notInstalled"
  | "notRunning"
  | "connecting"
  /** cutex runs but refused this computer's access token (HTTP 401; lib/firstRun tokenRefused). */
  | "unauthorized"
  /** Not reachable for another reason (a remote host down). */
  | "unreachable"
  | "connected";

export function hostStage(daemon: DaemonState, noHost: boolean): HostStage {
  if (noHost) return "noHost";
  if (daemon.kind === "connected") return "connected";
  if (daemon.kind === "connecting") return "connecting";
  if (daemon.kind === "unreachable" && daemon.setup) return daemon.setup;
  if (daemon.kind === "error" && daemon.status === 401) return "unauthorized";
  return "unreachable";
}

/** Step 2 from the host's Profile list (null = not read yet). */
export type ProfileStage =
  | { kind: "unknown" }
  | { kind: "none" }
  /** Profiles that can run (default first), and those that still need a login / key. */
  | { kind: "some"; ready: ProfileItem[]; unready: { profile: ProfileItem; needs: "login" | "key" }[] };

type ProfileList = { defaultProfile: string | null; profiles: ProfileItem[] };

export function profileStage(list: ProfileList | null): ProfileStage {
  if (!list) return { kind: "unknown" };
  const ordered = orderProfiles(list);
  if (!ordered.length) return { kind: "none" };
  const ready: ProfileItem[] = [];
  const unready: { profile: ProfileItem; needs: "login" | "key" }[] = [];
  for (const p of ordered) {
    const problems = profileProblems(p, undefined);
    if (problems.includes("notLoggedIn")) unready.push({ profile: p, needs: "login" });
    else if (problems.includes("keyMissing")) unready.push({ profile: p, needs: "key" });
    else ready.push(p);
  }
  return { kind: "some", ready, unready };
}

/** The Profile step 3 uses: the one picked on the card while it still can run, else the first that can. */
export function chosenProfile(stage: ProfileStage, picked: string | null): ProfileItem | null {
  if (stage.kind !== "some") return null;
  return stage.ready.find((p) => p.name === picked) ?? stage.ready[0] ?? null;
}

export type StartStep = "host" | "profile" | "message";

/**
 * The open step. `confirmed`: the owner chose a Profile on the card (or it was the only one ready when the card
 * opened, see `profileSettled`); a host with several ready Profiles asks which one first.
 */
export function startStep(host: HostStage, profiles: ProfileStage, confirmed: boolean): StartStep {
  if (host !== "connected") return "host";
  if (profiles.kind !== "some" || !profiles.ready.length) return "profile";
  return confirmed ? "message" : "profile";
}

/** Exactly one Profile can run and none is waiting: nothing to choose, step 2 counts as done (the fast path). */
export function profileSettled(profiles: ProfileStage): boolean {
  return profiles.kind === "some" && profiles.ready.length === 1 && profiles.unready.length === 0;
}

interface AgentNames {
  displayName: string;
  formalAgentName?: string | null;
}

interface HostNames {
  active: readonly AgentNames[];
  retired?: readonly AgentNames[];
  hostRows?: Record<string, { name: string }>;
}

/** Account names include Profiles that still need credentials. The sidebar can be partial. */
export function firstAgentName(profiles: ProfileStage, sidebar: HostNames | null, rejected: readonly string[] = []): string {
  const taken = new Set<string>();
  const reserve = (name?: string | null) => {
    if (name) taken.add(name.trim().toLowerCase());
  };
  if (profiles.kind === "some") {
    for (const profile of profiles.ready) reserve(profile.name);
    for (const { profile } of profiles.unready) reserve(profile.name);
  }
  for (const agents of [sidebar?.active, sidebar?.retired]) {
    for (const agent of agents ?? []) {
      reserve(agent.formalAgentName);
      reserve(agent.displayName);
    }
  }
  for (const row of Object.values(sidebar?.hostRows ?? {})) reserve(row.name);
  for (const name of rejected) reserve(name);
  // Only suggest names for new agents. Existing names keep their original spelling.
  for (let n = 1; ; n++) {
    const candidate = `${APP_NAME}-${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export { firstCreateOutcomeUnknown, isAgentNameTaken, isNameConflict, mayRenameFirstAgent, modelProblem, rawErrorCode, type ModelProblem } from "../../lib/firstAgentErrors";

/** The first message must not be blank; the folder is needed unless the host gives a scratch workspace. */
export function canSend(text: string, folder: string, scratchOk: boolean): "ok" | "text" | "folder" {
  if (!text.trim()) return "text";
  if (!folder.trim() && !scratchOk) return "folder";
  return "ok";
}

/** Moved to lib/profileStartModel (新建项目 uses it too); kept here for the start module and its tests. */
export { startModelOf } from "../../lib/profileStartModel";

// ---- the checklist (owner 2026-12-09: 开始使用 can be reopened; its progress sits at the top of the sidebar) ----

export type ChecklistItem = "host" | "profile" | "agent" | "team";
export const CHECKLIST: readonly ChecklistItem[] = ["host", "profile", "agent", "team"];

export interface ChecklistFacts {
  connected: boolean;
  /** At least one Profile on the host can run. */
  profileReady: boolean;
  /** Agents on the host (active + archived). */
  agents: number;
  /** A project on the host that has a Director (its name), else null. */
  team: string | null;
}

export interface Checklist {
  done: Record<ChecklistItem, boolean>;
  count: number;
  total: number;
  /** The first item not done yet; null = all done. */
  next: ChecklistItem | null;
}

/** What 开始使用 counts as done, from the host's real state (nothing is ticked by hand). */
export function checklist(f: ChecklistFacts): Checklist {
  const done: Record<ChecklistItem, boolean> = {
    host: f.connected,
    profile: f.connected && f.profileReady,
    agent: f.connected && f.agents > 0,
    team: f.connected && f.team !== null,
  };
  const count = CHECKLIST.filter((k) => done[k]).length;
  return { done, count, total: CHECKLIST.length, next: CHECKLIST.find((k) => !done[k]) ?? null };
}

type ProjectRow = { director_cutex_session_id?: string | null; lifecycle?: string; presentation?: { display_name?: string | null } | null; project_id: string };

/** The first active project with a Director: 「项目团队」 is done. */
export function teamProjectOf(projects: readonly ProjectRow[] | null | undefined): string | null {
  const p = projects?.find((x) => !!x.director_cutex_session_id && (x.lifecycle ?? "active") === "active");
  return p ? p.presentation?.display_name?.trim() || p.project_id : null;
}

/** The Director of that project (接下来可以试试 › 让主管分一件事), or null without a team. */
export function teamDirectorOf(projects: readonly ProjectRow[] | null | undefined): string | null {
  return projects?.find((x) => !!x.director_cutex_session_id && (x.lifecycle ?? "active") === "active")?.director_cutex_session_id ?? null;
}
