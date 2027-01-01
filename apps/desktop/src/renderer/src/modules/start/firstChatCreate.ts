import type { LaunchOverrides, ProfileItem } from "../../../../shared/ipc";
import { apiFor } from "../../bridge";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { firstAgent, firstAgentIssue, useRetainedCreate, wizardIdentity, type Wizard, type FirstAgentIssue } from "../../lib/firstAgent";
import { useFirstChatSessions } from "../../lib/firstChatSession";
import { captureHostAction, onHostReset } from "../../lib/hostSwitch";
import { NO_PROGRESS } from "../../lib/newAgentSteps";
import { isClaudeProfile } from "../../lib/newAgentClaude";
import { cachedProfileList } from "../../lib/profileSnapshot";
import { mayRenameFirstAgent } from "./model";
import { noteFirstAgent } from "./state";

interface Choice {
  hostId: string;
  profile: ProfileItem;
  model: string;
  base: string;
  name?: string;
  folder: string;
}

export function availableName({ hostId, profile, base }: Choice, rejected?: string): string {
  const sidebar = sidebarOf(useApp.getState(), hostId);
  const names = [profile.name, rejected, ...(cachedProfileList(hostId)?.profiles ?? []).map(p => p.name)];
  for (const row of [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])]) names.push(row.displayName, row.formalAgentName ?? "");
  for (const row of Object.values(sidebar?.hostRows ?? {})) names.push(row.name);
  const taken = new Set(names.map(n => n?.trim().toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = base + n;
  return name;
}

export function accessDenied(issue: FirstAgentIssue): boolean {
  return !issue.unknown && !issue.saved && !issue.d.sessionId &&
    (issue.d.code === "agent_creation_access_denied" || issue.d.code === "launch_access_denied");
}

// Survive StrictMode, route remounts and a sidebar refresh while create is pending.
// A retry of an unchanged operation keeps both its body and request ID.
const pending = new Map<string, Promise<void>>();
onHostReset(host => pending.delete(host));

export function launchFirstChat(choice: Choice, ids: Map<string, string>): Promise<void> {
  const { hostId } = choice;
  const existing = pending.get(hostId);
  if (existing) return existing;
  const confirmed = useFirstChatSessions.getState()[hostId];
  if (confirmed) return useApp.getState().openAgent(confirmed.id, hostId);
  const work = run(choice, ids).finally(() => {
    if (pending.get(hostId) === work) pending.delete(hostId);
  });
  pending.set(hostId, work);
  return work;
}

async function run(choice: Choice, ids: Map<string, string>) {
  const { hostId, profile, model, folder } = choice;
  const current = captureHostAction(hostId);
  const check = () => {
    if (!current()) throw new Error("host_changed");
  };
  const features = featuresOf(useApp.getState(), hostId);
  if (!features.has("human-create-agent")) throw new Error("first_chat_unsupported");
  const claude = isClaudeProfile(profile);
  // Claude rejects Codex-specific sandbox fields. Its inherited mode can
  // bypass approvals, so only use an explicitly supported asking mode.
  if (claude ? !profile.claudeLaunchPermissionModes?.includes("default") : profile.cliKind !== "codex") {
    throw new Error("first_chat_permissions");
  }
  const launch: LaunchOverrides = claude ? { model, claudePermissionMode: "default" } : {
    model, sandbox: "workspace-write", approvalPolicy: "on-request", networkAccess: true, writableRoots: [],
    ...(features.has("launch-approvals-reviewer") ? { approvalsReviewer: "user" } : {}),
  };
  const host = apiFor(hostId);
  const identity = wizardIdentity(hostId, "chat", profile.name, folder, launch);
  const retained = useRetainedCreate.getState()[identity];
  // A model or permission change cannot silently turn an explicit recovery into a new create.
  if (!retained && Object.values(useRetainedCreate.getState()).some(row => row.host === hostId && row.chat?.profile === profile.name)) {
    throw new Error("first_chat_changed");
  }
  const wizard: Wizard = {
    folder, identity, chat: { profile: profile.name, model, folder }, requestId: retained?.requestId,
    canReplay: () => featuresOf(useApp.getState(), hostId).has("human-create-agent"),
  };
  const plan = {
    name: retained?.name ?? (choice.name?.trim() || availableName(choice)), start: true, director: false,
    wizard,
  };
  let fallback = false;
  let accessRetried = false;
  async function retryAccess<T>(call: () => Promise<T>, step: "create" | "start") {
    try { return await call(); }
    catch (e) {
      if (accessRetried || !accessDenied(firstAgentIssue(e, step))) throw e;
      accessRetried = true;
      return call();
    }
  }
  await firstAgent(hostId, {
    async create(start) {
      for (let attempt = 0; ; attempt++) {
        const body = { name: plan.name, ...(folder ? { cwd: folder } : {}), profile: profile.name, start, launch };
        const key = JSON.stringify(body);
        const requestId = retained?.requestId ?? ids.get(key) ?? crypto.randomUUID();
        wizard.requestId = requestId;
        ids.set(key, requestId);
        const request = { ...body, requestId };
        plan.wizard.replay = async () => {
          check();
          const created = await host.createAgent(request);
          if (!created.cutexSessionId?.trim()) throw new Error("request_outcome_unknown");
          if (created.permissionFallback) {
            // Keep the stopped identity. A runtime that substituted different
            // permissions must not start automatically or be recreated.
            fallback = true;
            throw Object.assign(new Error("agent_setup_incomplete"), {
              code: "agent_setup_incomplete", details: { cutexSessionId: created.cutexSessionId, step: "setup" },
            });
          }
          return created.cutexSessionId;
        };
        try {
          return await (retained ? plan.wizard.replay() : retryAccess(plan.wizard.replay, "create"));
        } catch (e) {
          const issue = firstAgentIssue(e);
          if (retained || choice.name || attempt || !issue.name || !mayRenameFirstAgent(issue.d.code)) throw e;
          plan.name = availableName(choice, plan.name);
        }
      }
    },
    async refresh() { check(); await useApp.getState().refreshHostSidebar(hostId); },
    async assignDirector() {},
    async start(id) {
      await retryAccess(async () => {
        check();
        await useApp.getState().sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, hostId);
      }, "start");
    },
  }, plan, NO_PROGRESS, () => {}, async id => {
    check();
    useFirstChatSessions.setState({ [hostId]: { id, profile: profile.name, model, scratch: !folder, claude, permissionFallback: fallback } });
    noteFirstAgent({ hostId, sessionId: id });
    await useApp.getState().openAgent(id, hostId);
  });
}
