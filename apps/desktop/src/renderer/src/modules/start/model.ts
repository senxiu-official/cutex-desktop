// 开始使用 (onboarding v3): which of the three steps is open, from what the app knows — the focus host's connection,
// its Profiles — and what the owner picked on the card. Pure (test/startModel.test.ts).
import type { DaemonState, ProfileItem } from "../../../../shared/ipc";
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

/** The new agent's name: the Profile's (its provider is what the owner recognises), else 「Cutex」. */
export function firstAgentName(profile: Pick<ProfileItem, "name"> | null): string {
  const name = profile?.name.trim();
  return name ? name.slice(0, 40) : "Cutex";
}

/** The first message must not be blank; the folder is needed unless the host gives a scratch workspace. */
export function canSend(text: string, folder: string, scratchOk: boolean): "ok" | "text" | "folder" {
  if (!text.trim()) return "text";
  if (!folder.trim() && !scratchOk) return "folder";
  return "ok";
}

/**
 * The model a new agent of this Profile starts with when the request names none: its default variant's model, else the
 * Profile's. null = cutex has to be told one (a freshly signed-in Codex Profile, a custom endpoint left empty), or it
 * refuses the create (`profile_model_unset`; older cutex `unsupported_profile: effective selected model missing`).
 */
export function startModelOf(profile: Pick<ProfileItem, "model" | "runtimeVariants" | "defaultVariant">): string | null {
  const variant = profile.runtimeVariants?.find((v) => v.id === profile.defaultVariant) ?? (profile.runtimeVariants?.length === 1 ? profile.runtimeVariants[0] : undefined);
  return variant?.defaults?.model?.trim() || profile.model?.trim() || null;
}

/** A refused create that is about the model: none chosen (`unset`), or the chosen one is not offered (`unavailable`). */
export type ModelProblem = "unset" | "unavailable";

const CODE = /^(?:Error invoking remote method '[^']*': )?(?:\w*Error: )?([a-z][a-z0-9]*(?:_[a-z0-9]+)+):\s*(.*)$/s;

export function modelProblem(error: unknown): ModelProblem | null {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const m = CODE.exec(text.trim());
  if (!m) return null;
  const code = m[1] ?? "";
  const detail = m[2] ?? "";
  if (code === "profile_model_unset") return "unset";
  if (code !== "unsupported_profile") return null;
  if (/model[^a-z]*(missing|unset|not set|required)|missing[^a-z]*model/i.test(detail)) return "unset";
  if (/modelUnavailable|model[^a-z]*(unavailable|not offered|not available|unknown)/i.test(detail)) return "unavailable";
  return null;
}

/** The raw code of a failed call (shown under the plain sentence), or the message itself when it has none. */
export function rawErrorCode(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  return CODE.exec(text)?.[1] ?? text;
}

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

/**
 * The sidebar bubble shows: a device that started from the empty card (`fresh`, so people who already had agents are
 * not prompted), not dismissed (「不再显示」 → guide `start.bubble` seen), the host connected with at least one agent (no
 * agents = the main area shows the full card), and something left to do.
 */
export function bubbleShown(o: { fresh: boolean; dismissed: boolean; list: Checklist; agents: number }): boolean {
  return o.fresh && !o.dismissed && o.list.done.host && o.agents > 0 && o.list.next !== null;
}
