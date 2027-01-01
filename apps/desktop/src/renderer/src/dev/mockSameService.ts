import type { SessionResource } from "@cutex-desktop/protocol";
import type { ProfileItem } from "../../../shared/ipc";
import type { SameServiceApi, SwitchGroups, SwitchPreview, SwitchReceipt } from "../../../shared/sameService";

const success = <Value,>(value: Value) => ({ ok: true as const, value: structuredClone(value) });
const failure = (code: string) => ({ ok: false as const, code, message: code });
const states = new Map<string, SwitchGroups>();
const previews = new Map<string, SwitchPreview>();
const receipts = new Map<string, SwitchReceipt>();
/** `?sameSwitch=` picks how a mock switch ends: `unconfirmed` / `unconfirmed-unknown` (source recovery not confirmed, with
 *  a known / unknown cause), `restored` (the source is back and the agent offline), `unsupported` (an old runtime). */
const outcome = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("sameSwitch");

export function mockSameService(host: () => string, profiles: () => Pick<ProfileItem, "id" | "name" | "model" | "baseUrl" | "allowSessionSwitch">[], session: (id: string) => SessionResource | undefined): SameServiceApi {
  const keys = (sessionId: string, id = "") => `${host()}\n${sessionId}\n${id}`;
  const groups = () => {
    if (!states.has(host())) {
      const members = profiles().filter(item => ["gamma", "GPT Studio", "GPT Lab"].includes(item.name));
      states.set(host(), { revision: 1, groups: members.length === 3 ? [{ id: "studio", name: "GPT", profileIds: members.map(item => item.id) }] : [] });
    }
    return states.get(host())!;
  };
  const source = (sessionId: string) => profiles().find(item => item.name === session(sessionId)?.profile);
  return {
    async profileSwitchGroups() { return success(groups()); },
    async changeProfileSwitchGroup({ expectedRevision, operation }) {
      const current = groups();
      if (current.revision !== expectedRevision) return failure("revision_conflict");
      const id = operation.kind === "create" ? crypto.randomUUID() : operation.id;
      const next = current.groups.filter(group => group.id !== id);
      if (operation.kind !== "delete") {
        if (next.some(group => group.profileIds.some(member => operation.profileIds.includes(member)))) return failure("profile_switch_group_member_conflict");
        next.push({ id, name: operation.name, profileIds: operation.profileIds });
      }
      states.set(host(), { revision: current.revision + 1, groups: next });
      return success(groups());
    },
    async sameServiceTargets(sessionId) {
      const current = source(sessionId);
      const group = groups().groups.find(row => current && row.profileIds.includes(current.id));
      const targets = profiles().filter(item => item.id !== current?.id && group?.profileIds.includes(item.id)).map(item => {
        const eligible = !!current?.allowSessionSwitch && item.allowSessionSwitch;
        return { profileId: item.id, eligible, reason: eligible ? null : { code: "profile_switch_disallowed", message: "" } };
      });
      const active = [...receipts].find(([key, row]) => key.startsWith(keys(sessionId)) && (row.status === "scheduled" || row.status === "running"));
      if (outcome === "unsupported") return success({ sessionRevision: session(sessionId)?.revision ?? 0, sourceProfileId: current?.id ?? null, groupRevision: groups().revision, targets: [], reason: { code: "profile_switch_runtime_unsupported", message: "" } });
      return success({ sessionRevision: session(sessionId)?.revision ?? 0, sourceProfileId: current?.id ?? null, groupRevision: groups().revision, targets, activeActionId: active?.[1].actionId });
    },
    async previewSameServiceSwitch(sessionId, targetProfileId, expectedRevision) {
      const current = source(sessionId);
      const target = profiles().find(item => item.id === targetProfileId);
      const waitingForTurnId = session(sessionId)?.runtime.activeTurnId ?? null;
      if (!current || !target) return failure("profile_not_found");
      const preview: SwitchPreview = {
        previewId: crypto.randomUUID(), expiresAt: new Date(Date.now() + 120_000).toISOString(), sourceProfileId: current.id, targetProfileId,
        targetEndpoint: target.baseUrl ? new URL(target.baseUrl).origin : null, targetModel: target.model ?? "gpt-5.5",
        sessionRevision: expectedRevision, when: waitingForTurnId ? "afterTurn" : "now", boundary: { throughTurnId: "turn-3", waitingForTurnId },
        context: { coverage: "complete", estimatedTokens: 3812, cache: "cold" },
      };
      previews.set(keys(sessionId, preview.previewId), preview);
      return success(preview);
    },
    async submitSameServiceSwitch(sessionId, actionId, previewId) {
      const prior = receipts.get(keys(sessionId, actionId));
      if (prior) return success(prior);
      const preview = previews.get(keys(sessionId, previewId));
      if (!preview || Date.parse(preview.expiresAt) <= Date.now()) return failure("profile_switch_preview_stale");
      previews.delete(keys(sessionId, previewId));
      const row: SwitchReceipt = {
        actionId, cutexSessionId: sessionId, nativeThreadId: session(sessionId)?.native?.threadId ?? null, throughTurnId: null,
        sourceProfileId: preview.sourceProfileId, targetProfileId: preview.targetProfileId, effectiveProfileId: preview.sourceProfileId,
        status: preview.when === "afterTurn" ? "scheduled" : "running", failure: null,
      };
      receipts.set(keys(sessionId, actionId), row);
      return success(row);
    },
    async sameServiceReceipt(sessionId, actionId) {
      const row = receipts.get(keys(sessionId, actionId));
      if (!row) return failure("profile_switch_action_not_found");
      const resource = session(sessionId);
      if (row.status === "scheduled" && !resource?.runtime.activeTurnId) row.status = "running";
      else if (row.status === "running" && (outcome === "unconfirmed" || outcome === "unconfirmed-unknown")) {
        row.status = "failed";
        row.effectiveProfileId = null;
        const detail = "could not start the source runtime: app-server exited before initialize (exit code 1)";
        row.failure = { code: "profile_switch_recovery_unconfirmed", message: `Source recovery has not been confirmed: ${detail}`, recovery: "unconfirmed",
          cause: outcome === "unconfirmed" ? "profile_switch_target_unavailable" : "profile_switch_newer_reason", detail };
      } else if (row.status === "running" && outcome === "restored") {
        row.status = "failed";
        row.failure = { code: "profile_switch_target_unavailable", message: "", recovery: "sourceRestored" };
        if (resource) {
          resource.runtime = { ...resource.runtime, status: "offline", activeTurnId: null } as typeof resource.runtime;
          resource.revision++;
        }
      } else if (row.status === "running") {
        row.status = "switched";
        row.effectiveProfileId = row.targetProfileId;
        row.throughTurnId = "turn-3";
        const name = profiles().find(item => item.id === row.targetProfileId)?.name;
        if (name && resource) {
          resource.profile = resource.configuredProfile = resource.launchedProfile = name;
          resource.revision++;
        }
      }
      return success(row);
    },
  };
}
