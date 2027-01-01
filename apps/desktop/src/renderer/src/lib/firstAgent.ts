import { create } from "zustand";
import { agentDiagnostic, type AgentDiagnostic } from "../../../shared/agentDiagnostics";
import { firstCreateOutcomeUnknown, isNameConflict, rawErrorCode } from "./firstAgentErrors";
import { NewAgentStepError, runNewAgentSteps, type NewAgentOps, type NewAgentProgress } from "./newAgentSteps";
import { isHostBusyActionPending } from "./hostBusyActions";
import { captureHostAction, onHostReset } from "./hostSwitch";

type Stage = "create" | "start" | "message" | "setup" | "ready";
export function firstAgentIssue(error: unknown, step: Stage = "create") {
  const cause = error instanceof NewAgentStepError ? error.cause : error;
  const diagnostic = (cause as { diagnostic?: AgentDiagnostic })?.diagnostic ?? agentDiagnostic(cause);
  const code = diagnostic.code ?? rawErrorCode(cause);
  const d = { ...diagnostic, code };
  const saved = d.recovery === "adoptSavedNative" || d.recovery === "inspectSavedNative";
  const unknown = step !== "setup" && step !== "ready" && (firstCreateOutcomeUnknown(code) ||
    (code === "agent_setup_incomplete" && !d.sessionId) || d.unknown ||
    !!(d.startCode && firstCreateOutcomeUnknown(d.startCode)) ||
    !!(d.originalCode && firstCreateOutcomeUnknown(d.originalCode)));
  if (step === "create" && d.sessionId) step = d.step === "start" ? "start" : "setup";
  const name = !saved && !unknown && step === "create" && (!!d.suggestedName || code === "agent_name_invalid" || isNameConflict(code));
  // A nested start refusal is about an existing agent. The outer create is never repeatable.
  const retry = !unknown && !saved && !name && !isHostBusyActionPending(cause) &&
    (step === "start" ? (!d.sessionId || d.startRetryable === true) :
      step === "ready" || step === "message" || (step === "create" && d.retryable === true && !d.sessionId));
  return { d, step, saved, unknown, name, retry };
}
export type FirstAgentIssue = ReturnType<typeof firstAgentIssue>;

// Only the first-message form has a Send action. Other callers may offer
// explicit recovery but cannot claim that pressing Send will reuse their ID.
interface MessageForm {
  profileId: string | null;
  profileName: string | null;
  model: string;
  defaultModel: string | null;
  requestId?: string;
}
// An abandoned first-run create may be retried explicitly. Keep only the
// request identity, never a draft, profile object, or executable replay.
interface ChatChoice {
  profile: string;
  model: string;
  folder: string;
}
interface Retained {
  host: string;
  chat?: ChatChoice;
  newAgent?: true;
  name: string;
  requestId: string;
  startedAt: number;
  supported: boolean;
  current: () => boolean;
}
export const useRetainedCreate = create<Record<string, Retained>>(() => ({}));
export function wizardIdentity(host: string, mode: "chat" | "message", profile: string | null, cwd: string, launch: unknown) {
  return JSON.stringify([host, mode, profile, cwd.trim(), launch]);
}
export interface Wizard {
  chat?: ChatChoice;
  folder: string;
  form?: MessageForm;
  replay?: () => Promise<string>;
  identity?: string;
  requestId?: string;
  canReplay?: () => boolean;
}
type Plan = Parameters<typeof runNewAgentSteps>[1] & {
  name: string;
  wizard?: Wizard;
  newAgent?: { identity: string; requestId: string };
};
type Pending = FirstAgentIssue & {
  draft?: { name: string; message: string; folder: string; form?: MessageForm };
  abandon?: () => void;
  newAgent?: true;
  expiresAt?: number;
  resume?: () => Promise<void>;
  busy?: boolean;
};
// Navigating back, a host switch and sidebar refreshes can all unmount MessageStep.
export const useUnresolvedCreate = create<Record<string, Pending>>(() => ({}));
const inFlight = new Set<string>();
const createKey = (host: string, name: string) => JSON.stringify([host, name.trim().toLowerCase()]);
export const unresolvedFor = (host: string, name: string) => (state: Record<string, Pending>) => state[createKey(host, name)];

const replayWindow = 24 * 60 * 60 * 1000;
export function canRetryRetained(row: Pick<Retained, "startedAt" | "current" | "supported">) {
  const age = Date.now() - row.startedAt;
  return row.supported && row.current() && age >= 0 && age < replayWindow;
}

export function expireRecovery(host: string, row: Pending) {
  if (!row.draft || unresolvedFor(host, "")(useUnresolvedCreate.getState()) !== row) return;
  const disabled = { ...row, busy: false, resume: undefined, expiresAt: undefined };
  useUnresolvedCreate.setState({ [createKey(host, row.draft.name)]: disabled, [createKey(host, "")]: disabled });
}

// Reusing the same host label does not establish the same idempotency store.
onHostReset(host => {
  const row = unresolvedFor(host, "")(useUnresolvedCreate.getState());
  if (row?.resume) expireRecovery(host, row);
});

interface Recovery {
  issue: FirstAgentIssue;
  task: boolean;
  draft?: string;
  busy?: boolean;
  retry?: (online: boolean) => Promise<void>;
}
const keyOf = (host: string, id: string) => JSON.stringify([host, id]);
export const useFirstAgentRecovery = create<Record<string, Recovery>>(() => ({}));
export const recoveryFor = (host: string, id: string) => (state: Record<string, Recovery>) => state[keyOf(host, id)];
export function dismissRecovery(host: string, id: string) {
  useFirstAgentRecovery.setState(({ [keyOf(host, id)]: _, ...rest }) => rest, true);
}

/** Hand off only the remaining steps to the conversation. No retry there can create another agent. */
export async function firstAgent(
  host: string, ops: NewAgentOps, plan: Plan, initial: NewAgentProgress,
  update: (progress: NewAgentProgress) => void,
  open: (id: string, host: string) => Promise<void>, done?: (id: string) => void,
) {
  const guard = createKey(host, plan.wizard ? "" : plan.name);
  if (inFlight.has(guard)) return;
  inFlight.add(guard);
  try {
    await runFirstAgent(host, ops, plan, initial, update, open, done);
  } finally {
    inFlight.delete(guard);
  }
}

async function runFirstAgent(
  host: string, ops: NewAgentOps, plan: Plan, initial: NewAgentProgress,
  update: (progress: NewAgentProgress) => void,
  open: (id: string, host: string) => Promise<void>, done?: (id: string) => void,
) {
  const wizard = plan.wizard;
  const attempt = wizard ?? plan.newAgent;
  const retained = attempt?.identity ? useRetainedCreate.getState()[attempt.identity] : undefined;
  const supported = retained?.supported ?? (wizard?.canReplay?.() !== false);
  const startedAt = retained?.startedAt ?? Date.now();
  const sameHost = retained?.current ?? captureHostAction(host);
  const withinWindow = () => canRetryRetained({ supported, startedAt, current: sameHost }) && wizard?.canReplay?.() !== false;
  const pending = unresolvedFor(host, plan.name)(useUnresolvedCreate.getState()) ??
    (plan.wizard ? unresolvedFor(host, "")(useUnresolvedCreate.getState()) : undefined);
  if (!initial.agent && pending) throw new NewAgentStepError("create", new Error("request_outcome_unknown: "));
  function forgetIdentity() {
    const key = attempt?.identity;
    if (key && retained && useRetainedCreate.getState()[key] === retained) {
      useRetainedCreate.setState(({ [key]: _, ...rest }) => rest, true);
    }
  }
  let progress = initial;
  const { start, submit } = ops;
  const task = !!plan.message?.trim() || !!plan.extra?.length;
  function publish(id: string, issue: FirstAgentIssue) {
    const key = keyOf(host, id);
    const row: Recovery = { issue, task, draft: plan.message };
    if (issue.retry) row.retry = async online => {
      if (useFirstAgentRecovery.getState()[key] !== row) return;
      useFirstAgentRecovery.setState({ [key]: { ...row, busy: true } });
      let stage = issue.step;
      try {
        if (stage !== "message" && !online) {
          stage = "start";
          await start(id);
        }
        if (task && submit) {
          stage = "message";
          await submit(id, plan.message?.trim() ?? "", plan.extra ?? []);
        }
      } catch (cause) {
        publish(id, firstAgentIssue(cause, stage));
        return;
      }
      dismissRecovery(host, id);
      done?.(id);
    };
    useFirstAgentRecovery.setState({ [key]: row });
  }
  async function handoff(id: string, issue: FirstAgentIssue) {
    forgetIdentity();
    publish(id, issue);
    if (!progress.agent) {
      update({ ...progress, agent: id });
      await ops.refresh().catch(() => {});
    }
    await open(id, host);
  }
  async function remember(issue: FirstAgentIssue) {
    const key = createKey(host, plan.name);
    const wizardKey = createKey(host, "");
    const row: Pending = { ...issue };
    const save = (next: Pending) => useUnresolvedCreate.setState({ [key]: next, ...(plan.wizard ? { [wizardKey]: next } : {}) });
    if (plan.wizard) row.draft = { name: plan.name, folder: plan.wizard.folder, message: plan.message ?? "", form: plan.wizard.form };
    const replay = wizard?.replay;
    const identity = attempt?.identity;
    const requestId = attempt?.requestId;
    if (identity && requestId && issue.unknown && !issue.saved) {
      // Dismiss locally only. No host mutation, no name-based adoption and
      // no new ID even if a sidebar refresh would pick a different name.
      row.abandon = () => {
        const state = useUnresolvedCreate.getState();
        if (state[key]?.abandon !== row.abandon || state[key]?.busy || (wizard && state[key] !== state[wizardKey])) return;
        useRetainedCreate.setState({ [identity]: { host, chat: wizard?.chat, newAgent: row.newAgent, name: plan.name, requestId, startedAt, supported, current: sameHost } });
        useUnresolvedCreate.setState(({ [key]: _, ...rest }) => {
          if (wizard) delete rest[wizardKey];
          return rest;
        }, true);
      };
      if (plan.newAgent) row.newAgent = true;
    }
    // A lost transport reply permits explicit recovery of the *same* request.
    // A host-declared unknown outcome has no direct replay button. Saved native
    // sessions and expired keys never authorize creation.
    const replayable = issue.step === "create" && issue.unknown && !issue.saved && !issue.d.unknown &&
      !issue.d.originalCode && !issue.d.startCode && issue.d.retryable !== false &&
      (!issue.d.code || /^(?:request_timeout|request_timed_out|request_in_progress)$/.test(issue.d.code));
    save({ ...row, busy: true });
    const checked = await ops.refresh().then(() => true, () => false);
    if (replay && replayable && withinWindow()) {
      if (checked && row.draft?.form?.requestId) row.expiresAt = startedAt + replayWindow;
      row.resume = resume;
    }
    async function resume() {
      if (useUnresolvedCreate.getState()[key] !== row) return;
      if (!replay || !withinWindow()) return expireRecovery(host, row);
      const waiting = { ...row, busy: true };
      save(waiting);
      const refreshed = checked || await ops.refresh().then(() => true, () => false);
      if (useUnresolvedCreate.getState()[key] !== waiting) return;
      if (!withinWindow()) return expireRecovery(host, waiting);
      if (!refreshed) return save(row);
      let id: string;
      let result = firstAgentIssue(null, "ready");
      try {
        id = await replay();
        if (!sameHost() || useUnresolvedCreate.getState()[key] !== waiting) return;
        if (!id) return save(row);
      } catch (e) {
        if (!sameHost() || useUnresolvedCreate.getState()[key] !== waiting) return;
        result = firstAgentIssue(e);
        // A same-name entry, even a unique one, is not a receipt for our request.
        if (!result.d.sessionId) {
          if (result.saved || result.unknown) return remember(result);
          return save({ ...row, resume: undefined, expiresAt: undefined });
        }
        id = result.d.sessionId;
      }
      useUnresolvedCreate.setState(({ [key]: _, [wizardKey]: __, ...rest }) => rest, true);
      await handoff(id, result);
    }
    save(row);
  }
  let agent: string;
  try {
    // A receipt for a previously uncertain create authorizes opening it.
    // Starting it and sending a message remain separate, explicit choices.
    if (retained && !initial.agent) {
      if (!withinWindow() || plan.name !== retained.name || attempt?.requestId !== retained.requestId) {
        throw new NewAgentStepError("create", new Error("request_outcome_unknown"));
      }
      try {
        agent = await ops.create(false);
        if (!agent?.trim()) throw new Error("request_outcome_unknown");
      } catch (e) {
        const issue = firstAgentIssue(e);
        throw new NewAgentStepError("create", issue.d.sessionId || issue.saved || issue.unknown ? e : new Error("request_outcome_unknown"));
      }
      if (!sameHost()) throw new NewAgentStepError("create", new Error("request_outcome_unknown"));
      return handoff(agent, firstAgentIssue(null, "ready"));
    }
    agent = await runNewAgentSteps(ops, plan, initial, p => { progress = p; update(p); });
  } catch (error) {
    const step = error instanceof NewAgentStepError ? error.step : "setup";
    if (step === "appearance" || step === "director") throw error;
    const issue = firstAgentIssue(error, step);
    const id = progress.agent ?? issue.d.sessionId;
    if (id) return handoff(id, issue);
    if (issue.unknown || issue.saved) await remember(issue);
    throw error;
  }
  done?.(agent);
  await open(agent, host);
}
