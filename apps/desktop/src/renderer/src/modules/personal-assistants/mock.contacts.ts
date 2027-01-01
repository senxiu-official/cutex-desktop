import type { DesktopApi } from "../../../../shared/ipc";
import { QUERY, Refusal } from "./mock.config";
import { iso, type HostState } from "./mock.state";

// 联络 (ContactsCard; contract .claude/reports/pa-communications-contract-20261202.md). On by default; `?paComm=off`: a
// host without the capability (需要主机升级); `?paComm=conflict`: the first write answers revision_conflict. With
// `?paCreated` the workstation's 岸宝 is a cross-host peer. One page per assistant, kept across reads.
export const PA_COMM = QUERY.get("paComm") ?? "on";
/**
 * `?paSuspended` (with `?paOwner&paCreated`): 已暂停 sides and their reasons — 生活助理 → 岸宝 and 岸宝 → 生活助理 (the
 * hosts cannot see each other's assistant: 查看跨机协作), 生活助理 → 小爱 (小爱 turned off). `=nolinks`: workstation has
 * no 跨机协作 (dev/mockBridge.ts), so its button says why it cannot open.
 */
const PA_SUSPENDED = QUERY.has("paSuspended");
/**
 * 允许发送请求 (R2 .claude/reports/R2-contract-rush.md; 生活助理's remote Director row Ops 主管 on workstation). Writes keep
 * the action id: the same id and body answer the stored result, a different body action_conflict. `?paRequest=on`: the
 * row starts with request on; `old`: an older cutex (invalid_arguments); `lost`: the first write is applied but its
 * answer is lost (sent again with the same id); `unavailable`: the first write answers assistant_unavailable and is not
 * applied; `unchanged`: 开启 answers unchanged=true (the list was stale); `none`: no remote Director row; `revoked`:
 * the only remote Director row was revoked (the section says to restore it first).
 */
const PA_REQUEST = QUERY.get("paRequest");
let requestFault = PA_REQUEST === "lost" || PA_REQUEST === "unavailable";
const commActions = new Map<string, { body: string; result: import("../../../../shared/paContacts").PaCommPatchResult }>();
// `?ownerPair=…` (peers mock): until this machine and workstation are paired as the same owner's, cutex lists 岸宝's
// owner-set grants as suspended (its directory leaves out a host without same-owner enrollment).
const PA_PAIR_SUSPENDED = ["none", "ordinary", "unconfirmed", "offline", "interrupted", "resumeConfirmed", "conflict"].includes((QUERY.get("ownerPair") ?? "").replace(/-upgrade$/, ""));
type CommPage = import("../../../../shared/paContacts").PaCommPage;
type CommGrant = import("../../../../shared/paContacts").PaCommGrant;
const commPages = new Map<string, CommPage>();
const commRecent = new Map<string, import("../../../../shared/paContacts").PaCommRecent[]>();
let commConflict = PA_COMM === "conflict";
const LIFE_ID = "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8";
const RESEARCH_ID = "pa-9e3b7d1c5a4f4e2b9c8d7a6b5c4d3e2f";
const XIAOAI_ID = "pa-cc6ad18163d0468f92bd5ad861e34449";
const ANBAO_ID = "pa-kb0a1b2c3d4e5f60718293a4b5c6d7e8";
const LOCAL_INSTANCE = "ci-mock-pa-local";
const WORKSTATION_INSTANCE = "ci-mock-pa-ssh-7a3f01c2";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
function commSeed(state: HostState, assistantId: string): CommPage {
  const me = { kind: "assistant" as const, instanceId: state.instance, assistantId };
  const pa = (instanceId: string, id: string) => ({ kind: "assistant" as const, instanceId, assistantId: id });
  const out = (id: string, to: ReturnType<typeof pa>, mode: "default" | "explicit", st: CommGrant["state"], used: string | null = null): CommGrant =>
    ({ id, direction: "outbound", from: me, to, source: "owner", ownerMode: mode, operations: ["note", "request"], state: st, expiresAt: null, lastUsedAt: used });
  const items: CommGrant[] = [];
  if (assistantId === LIFE_ID) {
    items.push(out("cg-life-research", pa(LOCAL_INSTANCE, RESEARCH_ID), "default", "active", iso(60 * 5)));
    items.push(out("cg-life-xiaoai", pa(LOCAL_INSTANCE, XIAOAI_ID), "explicit", PA_SUSPENDED ? "suspended" : "disabled"));
    items.push(out("cg-life-anbao", pa(WORKSTATION_INSTANCE, ANBAO_ID), "explicit", PA_SUSPENDED || PA_PAIR_SUSPENDED ? "suspended" : "active", iso(60 * 26)));
    const dir = (id: string, instanceId: string, projectId: string, sessionId: string, label: string, projectLabel: string, st: CommGrant["state"], expiresAt: string | null, used: string | null): CommGrant =>
      ({ id, direction: "inbound", from: { kind: "director", instanceId, projectId, sessionId, authorityEpoch: 3, label, projectLabel }, to: me, source: "autoDirectorReply", operations: ["note", "reply"], state: st, expiresAt, lastUsedAt: used });
    items.push(dir("cg-dir-desktop", LOCAL_INSTANCE, "desktop", "eva", "sample-lead", "cutex-desktop", "active", inDays(6), iso(60 * 2)));
    if (PA_REQUEST !== "none") {
      const ops = dir("cg-dir-ops", WORKSTATION_INSTANCE, "ops", "ops-lead", "Ops 主管", "Ops", "active", inDays(2), null);
      items.push(PA_REQUEST === "on" ? { ...ops, operations: ["note", "reply", "request"], ownerMode: "explicit", expiresAt: null, lastUsedAt: iso(60 * 3) }
        : PA_REQUEST === "revoked" ? { ...ops, state: "revoked", expiresAt: null } : ops);
    }
    items.push(dir("cg-dir-wave", LOCAL_INSTANCE, "waveline", "kai", "Waveline 主管", "Waveline", "revoked", null, iso(60 * 24 * 3)));
  } else if (assistantId === RESEARCH_ID) {
    items.push(out("cg-research-life", pa(LOCAL_INSTANCE, LIFE_ID), "default", "active"));
  } else if (assistantId === ANBAO_ID) {
    items.push(out("cg-anbao-life", pa(LOCAL_INSTANCE, LIFE_ID), "explicit", PA_SUSPENDED || PA_PAIR_SUSPENDED ? "suspended" : "active", iso(60 * 25)));
  } else if (assistantId === XIAOAI_ID) {
    items.push(out("cg-xiaoai-life", pa(LOCAL_INSTANCE, LIFE_ID), "default", "active"));
  }
  return { revision: 5, directorReplyPolicy: { ttlDays: 7 }, items, nextCursor: null };
}
function commRecentSeed(assistantId: string) {
  if (assistantId !== LIFE_ID) return [];
  const peer = (instanceId: string, id: string) => ({ kind: "assistant" as const, instanceId, assistantId: id });
  return [
    { communicationId: "cm-4", direction: "inbound" as const, peer: { kind: "director" as const, instanceId: LOCAL_INSTANCE, projectId: "desktop", sessionId: "eva", authorityEpoch: 3, label: "sample-lead", projectLabel: "cutex-desktop" }, kind: "reply" as const, summary: "回归已核对：r313 候选通过，附验证记录", state: "delivered" as const, updatedAt: iso(60 * 2) },
    { communicationId: "cm-3", direction: "outbound" as const, peer: peer(LOCAL_INSTANCE, RESEARCH_ID), kind: "request" as const, summary: "请整理本周论文阅读清单里和课程冲突的部分", state: "accepted" as const, updatedAt: iso(60 * 5) },
    { communicationId: "cm-2", direction: "inbound" as const, peer: peer(WORKSTATION_INSTANCE, ANBAO_ID), kind: "note" as const, summary: "周四下午的课程改到 3 点，已更新日历", state: "replied" as const, updatedAt: iso(60 * 25) },
    { communicationId: "cm-1", direction: "outbound" as const, peer: peer(LOCAL_INSTANCE, XIAOAI_ID), kind: "note" as const, summary: "提醒：周末的体检预约需要确认", state: "blocked" as const, updatedAt: iso(60 * 30) },
  ];
}
// 消息唤醒 (r337 pa-message-wake-v1; `?paWake=off`: an older host without it; `?paWake=b383`: the first r337 build, values
// only, no sources and no clearing). Per page: the switch, each sender's own preference (grant id) and each local
// project's; the page's fields are worked out on read as cutex does (message_wake.rs `append_view`, a42e18b2).
const PA_WAKE = PA_COMM !== "off" && QUERY.get("paWake") !== "off";
const PA_WAKE_SOURCES = QUERY.get("paWake") !== "b383";
type Wake = import("../../../../shared/paContacts").PaWake;
const DEFAULT_WAKE: Wake = { mode: "coalesce", minutes: 2 };
const commWake = new Map<string, { enabled: boolean; contacts: Map<string, Wake>; projects: Map<string, Wake> }>();
function wakeSeed(assistantId: string) {
  const life = assistantId === LIFE_ID;
  return {
    enabled: !QUERY.has("paWakeOff"),
    contacts: new Map<string, Wake>(life ? [["cg-dir-ops", { mode: "coalesce", minutes: 10 }], ["mg-remote", { mode: "never" }]] : []),
    projects: new Map<string, Wake>(life ? [["desktop", { mode: "always" }]] : []),
  };
}
function withWake(p: CommPage, w: ReturnType<typeof wakeSeed>, instance: string, assistantId: string): CommPage {
  if (!PA_WAKE) return p;
  const view = (grant: string | null, project: string | null) => {
    const own = grant ? w.contacts.get(grant) : undefined;
    const rule = project ? w.projects.get(project) : undefined;
    const [configured, source] = own ? [own, "grant"] : rule ? [rule, "project"] : [DEFAULT_WAKE, "default"];
    if (!PA_WAKE_SOURCES) return { wake: configured };
    return w.enabled
      ? { wake: configured, wakeSource: source, configuredWake: configured, configuredWakeSource: source }
      : { wake: { mode: "never" } as Wake, wakeSource: "off", configuredWake: configured, configuredWakeSource: source };
  };
  const members = assistantId === LIFE_ID ? [{ grantId: "mg-mika", senderHostId: "HOST-A", senderSessionId: "mika" }, { grantId: "mg-remote", senderHostId: "remote", senderSessionId: "0c7f3a2e-91d4-4b8a-a1e2-5f60718293a4" }] : [];
  return {
    ...p,
    items: p.items.map((g) => g.direction !== "inbound" ? g : { ...g, ...view(g.id, g.from.kind === "director" && g.from.instanceId === instance ? g.from.projectId : null) }),
    wakeOnMessage: w.enabled,
    defaultWake: DEFAULT_WAKE,
    projectWake: [...w.projects].map(([projectId]) => ({ projectId, ...view(null, projectId) })),
    mentionWake: members.map((m) => ({ ...m, ...view(m.grantId, null) })),
  };
}
export function commApi(state: HostState): Partial<DesktopApi> {
  if (PA_COMM === "off") return {};
  const key = (id: string) => `${state.instance}\n${id}`;
  const page = (id: string) => {
    if (!state.assistants.some((a) => a.id === id)) throw new Refusal("assistant_not_found", id);
    let p = commPages.get(key(id));
    if (!p) commPages.set(key(id), (p = commSeed(state, id)));
    return p;
  };
  const wakeOf = (id: string) => {
    let w = commWake.get(key(id));
    if (!w) commWake.set(key(id), (w = wakeSeed(id)));
    return w;
  };
  const view = (id: string) => withWake(page(id), wakeOf(id), state.instance, id);
  const wait = () => new Promise((r) => setTimeout(r, 120));
  return {
    async paCommunications(id) {
      await wait();
      const copy = structuredClone(view(id));
      // ?ownerPair: once the peers mock confirmed the pair, cutex lists the host again and the grants are active.
      if (PA_PAIR_SUSPENDED && (globalThis as { __cutexMockOwnerPaired?: boolean }).__cutexMockOwnerPaired) for (const g of copy.items) if (g.state === "suspended") g.state = "active";
      return copy;
    },
    async paCommunicationsRecent(id) {
      await wait();
      page(id);
      if (!commRecent.has(key(id))) commRecent.set(key(id), commRecentSeed(id));
      return { items: structuredClone(commRecent.get(key(id))!) };
    },
    async paCommunicationsPatch(id, patch) {
      await wait();
      const p = page(id);
      // An action id already used: the same body answers what it answered; another body is refused (R2).
      const body = JSON.stringify(patch.change);
      const seen = commActions.get(patch.actionId);
      if (seen) {
        if (seen.body !== body) throw new Refusal("action_conflict", "the action id was used for a different change");
        return structuredClone(seen.result);
      }
      if (patch.change.kind === "setDirectorRequest" && requestFault && PA_REQUEST === "unavailable") {
        requestFault = false;
        throw new Refusal("assistant_unavailable", "the assistant is not available");
      }
      if (commConflict || patch.expectedRevision !== p.revision) {
        commConflict = false;
        p.revision += 1;
        throw new Refusal("revision_conflict", "the list changed");
      }
      const ch = patch.change;
      let entry: CommGrant | null = null;
      if (ch.kind === "setPeer") {
        entry = p.items.find((g) => g.direction === "outbound" && g.to.kind === "assistant" && g.to.instanceId === ch.target.instanceId && g.to.assistantId === ch.target.assistantId) ?? null;
        if (!entry) p.items.push((entry = { id: `cg-${Date.now().toString(36)}`, direction: "outbound", from: { kind: "assistant", instanceId: state.instance, assistantId: id }, to: { kind: "assistant", ...ch.target }, source: "owner", ownerMode: "explicit", operations: ch.operations, state: "active", expiresAt: null, lastUsedAt: null }));
        Object.assign(entry, { ownerMode: "explicit", operations: ch.operations, state: ch.enabled ? "active" : "disabled" });
      } else if (ch.kind === "revoke" || ch.kind === "resumeDirectorAutoGrant") {
        entry = p.items.find((g) => g.id === ch.grantId) ?? null;
        if (!entry) throw new Refusal("communication_revoked", ch.grantId);
        if (ch.kind === "revoke") Object.assign(entry, { state: "revoked", expiresAt: null });
        else Object.assign(entry, { state: "active", expiresAt: p.directorReplyPolicy.ttlDays === null ? null : inDays(p.directorReplyPolicy.ttlDays) });
      } else if (ch.kind === "setDirectorRequest") {
        if (PA_REQUEST === "old") throw new Refusal("invalid_arguments", "unknown change kind");
        entry = p.items.find((g) => g.id === ch.grantId) ?? null;
        if (!entry) throw new Refusal("communication_grant_not_found", ch.grantId);
        if (entry.direction !== "inbound" || entry.from.kind !== "director" || entry.from.instanceId === state.instance) throw new Refusal("invalid_communication_target", ch.grantId);
        if (entry.state !== "active") throw new Refusal("invalid_communication_state", ch.grantId);
        const unchanged = entry.operations.includes("request") === ch.enabled || (PA_REQUEST === "unchanged" && ch.enabled);
        if (ch.enabled) Object.assign(entry, { operations: ["note", "reply", "request"], ownerMode: "explicit", expiresAt: null });
        else Object.assign(entry, { operations: ["note", "reply"], ownerMode: "default", expiresAt: p.directorReplyPolicy.ttlDays === null ? null : inDays(p.directorReplyPolicy.ttlDays) });
        if (unchanged) {
          const result = { revision: p.revision, directorReplyPolicy: structuredClone(p.directorReplyPolicy), entry: structuredClone(entry), unchanged: true };
          commActions.set(patch.actionId, { body, result });
          return structuredClone(result);
        }
      } else if (ch.kind === "setWakeOnMessage" || ch.kind === "setContactWake" || ch.kind === "setProjectWake") {
        if (!PA_WAKE) throw new Refusal("invalid_request", "unknown change");
        const w = wakeOf(id);
        if (ch.kind === "setWakeOnMessage") w.enabled = ch.enabled;
        else if (ch.kind === "setProjectWake") { if (ch.wake) w.projects.set(ch.projectId, ch.wake); else if (PA_WAKE_SOURCES) w.projects.delete(ch.projectId); else throw new Refusal("invalid_request", "wake: null"); }
        else {
          if (!view(id).items.some((g) => g.id === ch.grantId && g.direction === "inbound") && !view(id).mentionWake?.some((m) => m.grantId === ch.grantId)) throw new Refusal("communication_grant_not_found", ch.grantId);
          if (ch.wake) w.contacts.set(ch.grantId, ch.wake);
          else if (PA_WAKE_SOURCES) w.contacts.delete(ch.grantId);
          else throw new Refusal("invalid_request", "wake: null");
        }
        entry = ch.kind === "setContactWake" ? view(id).items.find((g) => g.id === ch.grantId) ?? null : null;
      } else {
        p.directorReplyPolicy = { ttlDays: ch.ttlDays };
      }
      p.revision += 1;
      const v = view(id);
      const result = { revision: p.revision, directorReplyPolicy: structuredClone(p.directorReplyPolicy), entry: entry && structuredClone(entry), ...(PA_WAKE ? { wakeOnMessage: v.wakeOnMessage, defaultWake: v.defaultWake, projectWake: v.projectWake } : {}) };
      commActions.set(patch.actionId, { body, result: structuredClone(result) });
      // ?paRequest=lost: applied, but the answer never reaches the desktop (it sends the same request again).
      if (ch.kind === "setDirectorRequest" && requestFault && PA_REQUEST === "lost") {
        requestFault = false;
        throw new Error("cutex management API unreachable at mock:// (socket hang up)");
      }
      return result;
    },
  };
}
