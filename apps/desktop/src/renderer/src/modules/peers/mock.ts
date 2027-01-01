// Browser-preview data for 跨主机 (cutex peers-v2; dev/mockTypes.ts): peers in every state, invite /
// join, policy PATCH (merge per field, exports / assumedCaps replaced whole, revision + 1), delete with
// its in-flight check, remote agents, audit, the global `peers` settings, and `cutex/peers/changed`
// on the host feed (outbox counts move every 20 s). The SSH host "alpha" stands in for a
// connection cutex does not see as loopback: every peer write there answers 403 loopback_only.
// `?peerdemo`: 10 s after an invite is created, the other host joins (pending → online).
// Ids / labels match the cross-host delegations of modules/delegations/mock.ts.
// cross-host-tell-wake: workstation-lab lets its tells wake agents here (30 / hour); the others keep the
// default (off). owner-local-only: under `?ownerdevice` (this desktop is a paired owner device on HOST-A)
// pairing / enabling peers answers 403 owner_local_only {action: peerPair | peerEnable | peersEnable}.
// Same-owner pairing (components/OwnerPairAction) between this machine and workstation (open with `?multihost`):
// `?ownerPair=none | ordinary | unconfirmed | paired | offline | interrupted | resumeConfirmed | conflict` (interrupted: this
// machine saved an upgrade epoch and lost workstation; resumeConfirmed: workstation confirmed it, this machine still
// waits; conflict: two different epochs), with `-upgrade` (e.g. `ordinary-upgrade`) when both
// records also negotiated peer.owner-pair-upgrade.v1 (cutex r337); the hosts then carry OWNER_PAIR_FEATURE, workstation
// accepts writes, and the run steps (invite → join → confirm ×2, or prepare on workstation → commit here) answer like cutex; `?ownerPairFail=join`
// makes the join answer peer_unreachable, `?ownerPairFail=preset` this machine's own-host preset owner_local_only.
// cutex R6 (R6-contract-257639547): every record carries `effectiveReview` — explicit once the owner saved a review (or a
// manual preset), `sameOwnerDefault` (never) for a confirmed same-owner host (HOST-A's record of workstation stands for one),
// else `pairingDefault`; own-host with `source: "ownerPair"` writes only exports / tellWake / visibility. `?legacyPeers`:
// hosts without R6 (no effectiveReview; own-host ignores the source and applies the manual preset).
import type { AskDetail, CutexRefusal, GlobalSettings } from "../../../../shared/ipc";
import { OWNER_PAIR_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE, OWN_HOST_FIELDS, PEER_OWN_HOST_FEATURE, PEER_OWN_HOST_REVERT_FEATURE, type OwnHostRevert, type OwnHostRevertBody, type OwnerPairUpgradeBody, PEER_POLICY_DEFAULT, PEERS_SETTINGS_DEFAULT, type PeerAgents, type PeerUsageQuery, type PeerAuditEntry, type PeerPatch, type PeerResult, type PeersSettings, type PeerView } from "../../../../shared/peers";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";

const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
const clone = <T>(x: T): T => structuredClone(x);
const FEATURES = ["asks.v1", "asks.snapshot.v1", "asks.close.v1", "agents.list.v1"];

// ---------- cutex R6 effectiveReview ----------
const LEGACY_REVIEW = typeof location !== "undefined" && new URLSearchParams(location.search).has("legacyPeers");
/** Records whose review the owner saved (a PATCH with review, or the manual preset). */
const explicitReview = new WeakSet<PeerView>();
/** Records standing for a confirmed same-owner host without a confirmed pairing scene (HOST-A's record of workstation). */
const SAME_OWNER = new Set(["ci-7373682d376133663031633200000000"]);
/** Set the record's `effectiveReview` as cutex R6 reports it (removed for `?legacyPeers`). */
function withEffective(p: PeerView): PeerView {
  if (LEGACY_REVIEW) {
    delete p.effectiveReview;
    return p;
  }
  p.effectiveReview = explicitReview.has(p) ? { review: p.policy.inbound.review, source: "explicit" }
    : SAME_OWNER.has(p.id) || p.ownerPairConfirmed === true ? { review: "never", source: "sameOwnerDefault" }
    : { review: p.policy.inbound.review, source: "pairingDefault" };
  return p;
}
/** A seeded record whose review the owner chose. */
function explicitly(p: PeerView): PeerView {
  explicitReview.add(p);
  return p;
}

function peer(id: string, label: string, hostId: string, platform: string, over: Partial<PeerView> = {}): PeerView {
  return {
    id,
    peerId: id,
    instanceId: id,
    label,
    hostId,
    platform,
    userId: "owner",
    urls: [`http://100.79.47.${10 + label.length}:24270`],
    enabled: true,
    protocol: 1,
    state: "online",
    createdAt: iso(5 * 86400),
    lastSeenAt: iso(20),
    lastError: null,
    nextProbeAt: null,
    features: { declared: FEATURES, negotiated: FEATURES },
    outboxPending: 0,
    outboxOldestAt: null,
    outboxOldestAgeSecs: null,
    deadLetterCount: 0,
    inflight: { outbound: 0, inbound: 0 },
    policy: clone(PEER_POLICY_DEFAULT),
    policyRevision: 1,
    ...over,
  };
}

const WORKSTATION_LAB = "ci-7a3f01c2b4d5e6f708192a3b4c5d6e7f";
const ALPHA = "ci-ae3e47b1c2d3e4f5a6b7c8d9e0f1a2b3";
const GPU_BOX = "ci-6b0c1d2e3f405162738495a6b7c8d9e0";

// `?longLists=N` (docs/ui/long-list.md §6): each list N rows in all (its usual rows plus generated ones); a bare flag is
// 30, the cap 5000. Mocks import only types from dev/, so this reads the parameter itself (as dev/longListsBatch1 does).
function extraRows<T>(existing: number, make: (i: number) => T): T[] {
  if (typeof location === "undefined") return [];
  const q = new URLSearchParams(location.search);
  if (!q.has("longLists")) return [];
  const raw = q.get("longLists") ?? "";
  const n = Number(raw);
  const total = raw.trim() === "" || !Number.isFinite(n) || n < 1 ? 30 : Math.min(Math.floor(n), 5000);
  return Array.from({ length: Math.max(0, total - existing) }, (_, k) => make(k + 1));
}

const peers: PeerView[] = [
  // `?paSuspended` (modules/personal-assistants/mock.ts): workstation as 个人助理 › 联络 names it (its PA instance id), not
  // connected, so 查看跨机协作 opens its details.
  ...(typeof location !== "undefined" && new URLSearchParams(location.search).has("paSuspended") ? [peer("ci-mock-pa-ssh-7a3f01c2", "workstation", "WORKSTATION", "linux", {
    state: "unreachable",
    lastSeenAt: iso(5 * 3600),
    lastError: { code: "peer_unreachable", message: "connect to http://100.64.0.97:24270 timed out after 5 s", details: {} },
    policy: { ...clone(PEER_POLICY_DEFAULT), outbound: { visibility: "all" } },
    policyRevision: 1,
  })] : []),
  // 协作 › 跨主机 · 我的主机: HOST-A's record of the connected SSH host workstation (the mock's instance id for it, dev/mockBridge).
  peer("ci-7373682d376133663031633200000000", "workstation", "WORKSTATION", "linux", {
    policyRevision: 3,
    policy: { inbound: { exports: [{ all: true }], accept: true, review: "ifTargetWider", assumedCaps: { sandbox: "workspace-write", networkAccess: false, unrestrictedServices: false }, maxOpenAsks: 20, asksPerHour: 60, tellWake: true, tellWakesPerHour: 60 }, outbound: { visibility: "all" } },
  }),
  explicitly(peer(WORKSTATION_LAB, "workstation-lab", "WORKSTATION", "linux", {
    urls: ["http://100.64.0.97:24270", "http://workstation.tail1234.ts.net:24270"],
    inflight: { outbound: 2, inbound: 2 },
    policyRevision: 4,
    policy: { inbound: { exports: [{ project: "desktop" }, { agent: "helper" }], accept: true, review: "always", assumedCaps: { sandbox: "read-only", networkAccess: false, unrestrictedServices: false }, maxOpenAsks: 20, asksPerHour: 60, tellWake: true, tellWakesPerHour: 30 }, outbound: { visibility: "all" } },
  })),
  peer(GPU_BOX, "gpu-box", "GPU-BOX", "linux", {
    state: "unreachable",
    lastSeenAt: iso(14 * 3600),
    nextProbeAt: iso(-40),
    lastError: { code: "peer_unreachable", message: "connect to http://100.64.0.98:24270 timed out after 5 s", details: {} },
    outboxPending: 3,
    outboxOldestAt: iso(13.5 * 3600),
    inflight: { outbound: 1, inbound: 0 },
    policy: { ...clone(PEER_POLICY_DEFAULT), outbound: { visibility: "all" } },
    policyRevision: 2,
  }),
  peer("ci-0d1a7c0ffee0d1a7c0ffee0d1a7c0ffe", "old-laptop", "OLD-LAPTOP", "windows", {
    state: "versionMismatch",
    lastSeenAt: iso(3 * 3600),
    lastError: { code: "peer_unsupported", message: "peer lacks required features", details: { missingFeatures: ["asks.close.v1", "agents.list.v1"] } },
    features: { declared: ["asks.v1", "asks.snapshot.v1"], negotiated: ["asks.v1", "asks.snapshot.v1"] },
  }),
  peer("ci-1d3c4a5b6c7d8e9f00112233445566ff", "nas", "NAS", "linux", {
    state: "identityChanged",
    lastSeenAt: iso(2 * 86400),
    lastError: { code: "identity_changed", message: "hello answered instance ci-99… instead of ci-1d3c…", details: {} },
  }),
  peer(ALPHA, "alpha-home", "ALPHA", "macos", {
    state: "removedByPeer",
    enabled: false,
    lastSeenAt: iso(9000),
    lastError: { code: "remote_credential_refused", message: "the peer removed this pairing", details: {} },
    deadLetterCount: 1,
  }),
  peer("ci-5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e", "spare", "SPARE", "windows", { enabled: false, state: "disabled", lastSeenAt: iso(6 * 86400) }),
];
// `?longLists=N`: N peers in all.
peers.push(...extraRows(peers.length, (i) => peer(`ci-list${String(i).padStart(30, "0")}`, `lab-peer-${String(i).padStart(3, "0")}`, `LAB-${i}`, "linux", { state: i % 7 === 0 ? "unreachable" : "online", lastSeenAt: iso(i * 600) })));

const settings: PeersSettings = { ...PEERS_SETTINGS_DEFAULT, enabled: true };

const agents: Record<string, PeerAgents> = {
  [WORKSTATION_LAB]: {
    fetchedAt: iso(25),
    agents: [
      { cutexSessionId: "cutex.4be81f2a9c", name: "proj-worker", short: "4be81f", status: "busy", runtime: "codex" },
      { cutexSessionId: "cutex.9b2e4f1d77", name: "proj-research", short: "9b2e4f", status: "idle", runtime: "codex" },
      { cutexSessionId: "cutex.c0de11aa22", name: "proj-director", short: "c0de11", status: "idle", runtime: "claude" },
      { cutexSessionId: "cutex.ee77ff0011", name: "proj-glm-research", short: "ee77ff", status: "offline", runtime: "codex" },
      // A host that exports a few hundred agents (owner report 2026-10-19) — the list must stay usable.
      ...Array.from({ length: 300 }, (_, i) => {
        const hex = (0x100000 + i * 7919).toString(16).slice(-6);
        return { cutexSessionId: `cutex.${hex}0000`, name: `worker-${String(i + 1).padStart(3, "0")}`, short: hex, status: i % 11 === 0 ? "busy" : i % 3 === 0 ? "offline" : "idle", runtime: i % 4 === 0 ? "claude" : "codex" };
      }),
    ],
  },
  [GPU_BOX]: { fetchedAt: iso(14 * 3600), agents: [{ cutexSessionId: "cutex.77aa01bc3d", name: "trainer", short: "77aa01", status: "idle", runtime: "codex" }] },
};

const inflight: Record<string, AskDetail[]> = {
  [WORKSTATION_LAB]: [
    { askId: "ask-px-run", title: "在 Workstation 上跑 DEMO 回归", requester: { kind: "agent", cutexSessionId: "lead", name: "Lead" }, targetCutexSessionId: "cutex.4be81f2a9c", targetName: "proj-worker", execution: "running", createdAt: iso(600), updatedAt: iso(30), revision: 5, remote: { peerId: WORKSTATION_LAB, label: "workstation-lab", targetName: "proj-worker", syncState: "synced" } },
    { askId: "ask-px-unknown", title: "核对 Workstation 的 asks 存储", requester: { kind: "agent", cutexSessionId: "lead", name: "Lead" }, targetCutexSessionId: "cutex.4be81f2a9c", targetName: "proj-worker", execution: "queued", createdAt: iso(2600), updatedAt: iso(300), revision: 3, remote: { peerId: WORKSTATION_LAB, label: "workstation-lab", targetName: "proj-worker", syncState: "remoteStateUnknown" } },
    { askId: "ask-pin-review", title: "复现 host-a 上的 ws 断线", requester: { kind: "peer", peerId: WORKSTATION_LAB, cutexSessionId: "cutex.9b2e4f1d77", name: "proj-research", label: "workstation-lab" }, targetCutexSessionId: "helper", targetName: "Helper", execution: "pendingReview", createdAt: iso(90), updatedAt: iso(90), revision: 1 },
    { askId: "ask-pin-queued", title: "给 r225 的回滚脚本做一次 dry-run", requester: { kind: "peer", peerId: WORKSTATION_LAB, cutexSessionId: "cutex.9b2e4f1d77", name: "proj-director", label: "workstation-lab" }, targetCutexSessionId: "helper", targetName: "Helper", execution: "queued", createdAt: iso(400), updatedAt: iso(400), revision: 2 },
  ],
  [GPU_BOX]: [
    { askId: "ask-px-held", title: "在 gpu-box 上重跑 proj-r12 的评估", requester: { kind: "agent", cutexSessionId: "lead", name: "Lead" }, targetCutexSessionId: "cutex.77aa01bc3d", targetName: "trainer", execution: "queued", createdAt: iso(1900), updatedAt: iso(1800), revision: 2, remote: { peerId: GPU_BOX, label: "gpu-box", targetName: "trainer", syncState: "peer_unreachable" } },
  ],
};

function audit(p: PeerView): PeerAuditEntry[] {
  if (p.state === "pending") return [];
  const rows: PeerAuditEntry[] = [];
  const base = p.state === "online" ? 30 : 14 * 3600;
  const routes = [
    ["out", "GET /peer/v1/hello", 200, null, 412],
    ["out", "GET /peer/v1/agents", 200, null, 1934],
    ["in", "PUT /peer/v1/asks/{askId}", 200, null, 2210],
    ["out", "POST /peer/v1/events", 200, null, 860],
    ["in", "GET /peer/v1/asks/{askId}", 200, null, 1302],
    ["out", "PUT /peer/v1/asks/{askId}", p.state === "online" ? 200 : 0, p.state === "online" ? null : "peer_unreachable", 0],
    ["in", "PUT /peer/v1/asks/{askId}", 403, "recipient_outside_boundary", 188],
  ] as const;
  for (let i = 0; i < 18; i++) {
    const [direction, route, status, code, bytes] = routes[i % routes.length]!;
    rows.push({ ts: iso(base + i * 410), direction, peerId: p.id, label: p.label, route, askId: route.includes("asks") ? `ask-${(0x5a3c + i).toString(16)}0f3c9e2a1b4d5c6e7f8091a2` : null, status, code, bytes, actingUser: "owner" });
  }
  return rows;
}

function refusal(code: string, message: string, access?: CutexRefusal["access"]): { ok: false; error: CutexRefusal } {
  return { ok: false, error: { code, message, ...(access ? { access } : {}) } };
}

/** `?ownerdevice` (no value / `local`): HOST-A is reached with a paired owner device token (dev/mockBridge.ts). */
const pairedHere = () => {
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
  return q.has("ownerdevice") && (q.get("ownerdevice") || "local") === "local" && !q.has("noownerlocal");
};
const ownerLocalOnly = (action: "peerPair" | "peerEnable" | "peersEnable") => refusal("owner_local_only", "only on the host itself or over SSH", { action, issuedVia: "pairing" });

const LABEL = /^[a-z0-9-]{1,32}$/;

function applyPatch(p: PeerView, body: PeerPatch): PeerView {
  if (body.label !== undefined) p.label = body.label;
  if (body.urls) p.urls = [...body.urls];
  if (body.enabled !== undefined) {
    p.enabled = body.enabled;
    p.state = body.enabled ? "online" : "disabled";
    if (body.enabled) p.lastSeenAt = new Date().toISOString();
  }
  if (body.policy?.inbound?.review !== undefined) explicitReview.add(p);
  if (body.policy) {
    p.policy = {
      inbound: { ...p.policy.inbound, ...(body.policy.inbound ?? {}) },
      outbound: { ...p.policy.outbound, ...(body.policy.outbound ?? {}) },
    };
    p.policyRevision = (p.policyRevision ?? 0) + 1;
  }
  return p;
}

let emitChanged: (peerId: string, reason: string) => void = () => {};



// ---------- same-owner pairing (?ownerPair) ----------
const PAIR_QUERY = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const PAIR_SCENE = PAIR_QUERY.get("ownerPair");
const PAIR_FAIL = PAIR_QUERY.get("ownerPairFail");
// ?ownerPairUndo=complete | partial | legacy (cutex r338 revert-own-host): with ?ownerPair=paired both hosts already ran
// the preset and keep what it replaced; partial: the other host's assumed caps were changed by hand since; legacy: hosts
// without the restore (r337), so the page shows where to adjust by hand.
const PAIR_UNDO = PAIR_QUERY.get("ownerPairUndo");
const PAIR_REVERT = PAIR_SCENE !== null && PAIR_UNDO !== "legacy";
const PAIR_HOST = "ssh-7a3f01c2";
// The connected hosts' instance ids as dev/mockUserLayout gives them (mockLayoutInstance; module mocks import no dev/).
const PAIR_LOCAL = `ci-${"a".repeat(32)}`;
const PAIR_REMOTE = `ci-${[...PAIR_HOST].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").padEnd(32, "0").slice(0, 32)}`;
const uuid = () => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]!);
const ownerPair: { atLocal: PeerView | null; atRemote: PeerView | null; invite: string | null; offer: string | null; emitRemote(reason: string): void } = (() => {
  const scene = (PAIR_SCENE ?? "").replace(/-upgrade$/, "");
  const epoch = "5f0c2a7e-3b1d-4c8e-9a6f-2d4b7e1c0a93";
  const negotiated = [...FEATURES, "pa.scope-sync.v1", "pa.communications.v1", ...(PAIR_SCENE?.endsWith("-upgrade") ? [OWNER_PAIR_UPGRADE_PEER_FEATURE] : [])];
  const at = (id: string, label: string, hostId: string, platform: string, over: Partial<PeerView>) => peer(id, label, hostId, platform, { features: { declared: negotiated, negotiated }, ...over });
  const pair = (local: Partial<PeerView>, remote: Partial<PeerView>) => ({ atLocal: at(PAIR_REMOTE, "workstation", "WORKSTATION", "linux", local), atRemote: at(PAIR_LOCAL, "host-a", "HOST-A", "windows", remote) });
  const both =
    scene === "ordinary" ? pair({}, {})
    : scene === "unconfirmed" ? pair({ ownerPairEpoch: epoch, ownerPairConfirmed: true }, { ownerPairEpoch: epoch, ownerPairConfirmed: false })
    : scene === "paired" ? pair({ ownerPairEpoch: epoch, ownerPairConfirmed: true }, { ownerPairEpoch: epoch, ownerPairConfirmed: true })
    : scene === "interrupted" ? pair({ ownerPairUpgradePendingEpoch: epoch }, {})
    : scene === "resumeConfirmed" ? pair({ ownerPairUpgradePendingEpoch: epoch }, { ownerPairEpoch: epoch, ownerPairConfirmed: true })
    : scene === "conflict" ? pair({ ownerPairEpoch: epoch, ownerPairConfirmed: true }, { ownerPairEpoch: "9b1e4d2c-7a3f-4e8b-b5c6-0d2f8a1e3c47", ownerPairConfirmed: true })
    : scene === "offline" ? pair({ ownerPairEpoch: epoch, ownerPairConfirmed: true, state: "unreachable", lastSeenAt: iso(3 * 3600) }, { ownerPairEpoch: epoch, ownerPairConfirmed: true, state: "unreachable", lastSeenAt: iso(3 * 3600) })
    : { atLocal: null, atRemote: null };
  if (PAIR_QUERY.has("peerLimits") && both.atRemote) both.atRemote.policy.inbound.tellWake = true;
  return { ...both, invite: null, offer: null, emitRemote: () => {} };
})();
const pairDelay = () => new Promise((r) => setTimeout(r, 500));
const OWNER_EPOCH = /^[0-9a-f-]{36}$/i;
/** cutex r337 `peer_for_upgrade`: a record already carrying another epoch (enrolled or pending) refuses the upgrade. */
const upgradeMismatch = (epoch: string): PeerResult<never> | null => {
  for (const r of [ownerPair.atLocal, ownerPair.atRemote]) {
    const other = [r?.ownerPairEpoch, r?.ownerPairUpgradePendingEpoch].find((e) => typeof e === "string" && e && e !== epoch);
    if (other) return refusal("owner_pair_mismatch", `pairing epoch mismatch (${other})`);
  }
  return null;
};

type Field = (typeof OWN_HOST_FIELDS)[number];
type Kept = { undoId: string; epoch: string; appliedAt: string; fields: Partial<Record<Field, { before: unknown; applied: unknown; kept?: boolean }>> };
/** What each record's host keeps for revert-own-host (r338), and its last answer by action id. */
const undoKept = new Map<PeerView, Kept>();
const revertReceipts = new Map<string, { digest: string; value: { peer: PeerView; revert: OwnHostRevert } }>();
const fieldOf = (r: PeerView, f: Field): unknown => (f === "visibility" ? r.policy.outbound.visibility : f === "tellWake" ? (r.policy.inbound.tellWake ?? false) : r.policy.inbound[f]);
const setField = (r: PeerView, f: Field, v: unknown) => {
  if (f === "visibility") r.policy.outbound = { ...r.policy.outbound, visibility: v as PeerView["policy"]["outbound"]["visibility"] };
  else r.policy.inbound = { ...r.policy.inbound, [f]: structuredClone(v) };
};
const sameValue = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
const syncUndoView = (r: PeerView) => {
  const k = undoKept.get(r);
  r.ownHostUndo = k && Object.keys(k.fields).length ? { epoch: k.epoch, undoId: k.undoId, fields: Object.keys(k.fields), appliedAt: k.appliedAt } : null;
};

/** The own-host preset (cutex policy.rs `own_host`) on one side's record. */
function ownHostAt(record: PeerView | null, peerId: string, other: string, source?: string): PeerResult<{ peer: PeerView; ownHost: { applied: boolean; verified: boolean; source?: string } }> {
  if (!record || peerId !== other) return refusal("peer_not_found", "no such peer");
  if (source !== undefined && source !== null && source !== "ownerPair" && !LEGACY_REVIEW) return refusal("own_host_source_unknown", "unknown own-host source");
  const link = source === "ownerPair" && !LEGACY_REVIEW;
  const before = structuredClone(record);
  // R6 one-gesture link: exports, wake, visibility only; the manual preset also accept, review (explicit) and caps.
  record.policy = link
    ? { inbound: { ...record.policy.inbound, exports: [{ all: true }], tellWake: true }, outbound: { visibility: "all" } }
    : { inbound: { ...record.policy.inbound, exports: [{ all: true }], accept: true, review: "ifTargetWider", assumedCaps: { sandbox: "workspace-write", networkAccess: false, unrestrictedServices: false }, tellWake: true }, outbound: { visibility: "all" } };
  if (!link) explicitReview.add(record);
  withEffective(record);
  record.policyRevision = (record.policyRevision ?? 0) + 1;
  if (PAIR_REVERT) {
    const epoch = record.ownerPairEpoch ?? "";
    const k = undoKept.get(record)?.epoch === epoch ? undoKept.get(record)! : { undoId: uuid(), epoch, appliedAt: new Date().toISOString(), fields: {} };
    for (const f of OWN_HOST_FIELDS) {
      const was = fieldOf(before, f);
      const now = fieldOf(record, f);
      if (k.fields[f]) k.fields[f]!.applied = structuredClone(now);
      else if (!sameValue(was, now)) k.fields[f] = { before: structuredClone(was), applied: structuredClone(now) };
    }
    if (Object.keys(k.fields).length) undoKept.set(record, k);
    syncUndoView(record);
  }
  return { ok: true, value: { peer: clone(record), ownHost: { applied: true, verified: true, ...(LEGACY_REVIEW ? {} : { source: link ? "ownerPair" : "manual" }) } } };
}

/** revert-own-host (r338) on one side: compare and write in one go; the record is consumed; the answer kept by action id. */
function revertAt(record: PeerView | null, peerId: string, other: string, body: OwnHostRevertBody): PeerResult<{ peer: PeerView; revert: OwnHostRevert }> {
  if (!record || peerId !== other) return refusal("peer_not_found", "no such peer");
  const digest = `${peerId}|${body.epoch}|${body.undoId}`;
  const seen = revertReceipts.get(body.actionId);
  if (seen) return seen.digest === digest ? { ok: true, value: clone(seen.value) } : refusal("idempotency_conflict", "action id reused for another request");
  const epoch = record.ownerPairEpoch ?? "";
  if (body.epoch !== epoch) return { ok: false, error: { code: "owner_pair_epoch_changed", message: "pairing epoch changed", details: { current: record.ownerPairEpoch ?? null } } as never };
  const k = undoKept.get(record);
  if (!k) return refusal("own_host_undo_missing", "no own-host record to restore");
  if (k.undoId !== body.undoId || k.epoch !== epoch) return refusal("own_host_undo_changed", "the own-host record changed");
  const fields: Record<string, "restored" | "kept" | "already"> = {};
  for (const f of OWN_HOST_FIELDS) {
    const rec = k.fields[f];
    if (!rec) continue;
    const now = fieldOf(record, f);
    if (sameValue(now, rec.before)) fields[f] = "already";
    else if (rec.kept || !sameValue(now, rec.applied)) fields[f] = "kept";
    else {
      setField(record, f, rec.before);
      fields[f] = "restored";
    }
  }
  if (Object.values(fields).includes("restored")) record.policyRevision = (record.policyRevision ?? 0) + 1;
  undoKept.delete(record);
  syncUndoView(record);
  const complete = !Object.values(fields).includes("kept");
  record.ownHostLastRevert = { epoch, undoId: k.undoId, complete, restoredAt: new Date().toISOString() };
  const value = { peer: clone(record), revert: { epoch, fields, complete } };
  revertReceipts.set(body.actionId, { digest, value: clone(value) });
  return { ok: true, value };
}

if (PAIR_UNDO && PAIR_UNDO !== "legacy" && ownerPair.atLocal && ownerPair.atRemote) {
  // Before the preset the remote host kept everything closed and the local one exported a project only.
  ownerPair.atLocal.policy = { ...ownerPair.atLocal.policy, inbound: { ...ownerPair.atLocal.policy.inbound, exports: [{ project: "cutex-e" } as never] } };
  ownHostAt(ownerPair.atLocal, PAIR_REMOTE, PAIR_REMOTE);
  ownHostAt(ownerPair.atRemote, PAIR_LOCAL, PAIR_LOCAL);
  if (PAIR_UNDO === "partial") {
    // Changed by hand on the other host after the preset: kept by the restore.
    ownerPair.atRemote.policy.inbound.assumedCaps = { ...ownerPair.atRemote.policy.inbound.assumedCaps, networkAccess: true };
    const k = undoKept.get(ownerPair.atRemote);
    if (k?.fields.assumedCaps) k.fields.assumedCaps.kept = true;
  }
}

/** confirm-owner-pair on one side: the record of the other host must carry this epoch. */
function confirmAt(record: PeerView | null, peerId: string, other: string, epoch: string): PeerResult<{ confirmed: boolean; epoch: string }> {
  if (!record || peerId !== other) return refusal("peer_not_found", "no such peer");
  if (!OWNER_EPOCH.test(epoch) || record.ownerPairEpoch !== epoch || !record.enabled) return refusal("owner_pair_mismatch", "pairing epoch mismatch");
  record.ownerPairConfirmed = true;
  // The assistants mock (modules/personal-assistants/mock.ts) lifts its suspended cross-host grants once both sides are confirmed.
  (globalThis as { __cutexMockOwnerPaired?: boolean }).__cutexMockOwnerPaired = ownerPair.atLocal?.ownerPairConfirmed === true && ownerPair.atRemote?.ownerPairConfirmed === true;
  return { ok: true, value: { confirmed: true, epoch } };
}

function hostSettingsView(core: MockCore): GlobalSettings {
  return core.settingsView() as GlobalSettings;
}

function localApi(core: MockCore) {
  const find = (id: string) => peers.find((p) => p.id === id);
  return {
    async peers() {
      if (core.legacy) return null;
      // The pairing scene's record of workstation replaces the plain one (?mh lists workstation among the peers too).
      if (PAIR_SCENE !== null) return { peers: clone([...peers.filter((p) => p.id !== ownerPair.atLocal?.id), ...(ownerPair.atLocal ? [ownerPair.atLocal] : [])].map(withEffective)) };
      return { peers: clone(peers.map(withEffective).map((p) => ({ ...p, outboxOldestAgeSecs: p.outboxOldestAt ? Math.floor((Date.now() - Date.parse(p.outboxOldestAt)) / 1000) : null }))) };
    },
    async createPeerInvite(request: { label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<import("../../../../shared/peers").PeerInvite>> {
      if (pairedHere()) return ownerLocalOnly("peerPair");
      if (request.sameOwnerInstanceId) {
        await pairDelay();
        if (request.sameOwnerInstanceId !== PAIR_REMOTE) return refusal("invalid_request", "unknown instance");
        ownerPair.invite = uuid();
        return { ok: true, value: { code: "K7QM-4TXP", expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), instanceId: PAIR_LOCAL, hostId: "HOST-A", urls: ["http://127.0.0.1:24270", "http://100.101.102.103:24270"] } };
      }
      const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
      // Same shape as cutex (management/v2/pairing.rs): 8 chars of this alphabet, shown as XXXX-XXXX.
      const raw = Array.from({ length: 8 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
      const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
      if (new URLSearchParams(location.search).has("peerdemo")) {
        const id = `ci-${Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}`;
        setTimeout(() => {
          peers.push(peer(id, request.label || "new-host", "NEW-HOST", "linux", { state: "pending", lastSeenAt: null }));
          emitChanged(id, "paired");
          setTimeout(() => {
            const p = find(id);
            if (!p) return;
            Object.assign(p, { state: "online", lastSeenAt: new Date().toISOString() });
            emitChanged(id, "online");
          }, 4000);
        }, 10_000);
      }
      return { ok: true, value: { code, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), instanceId: "ci-e7a0021b3c4d5e6f708192a3b4c5d6e7", hostId: "HOST-A", urls: ["http://127.0.0.1:24270", "http://100.101.102.103:24270", "http://host-a.tail1234.ts.net:24270"] } };
    },
    async addPeer(request: { url: string; code: string; label?: string }): Promise<PeerResult<PeerView>> {
      await new Promise((r) => setTimeout(r, 400));
      if (pairedHere()) return ownerLocalOnly("peerPair");
      // cutex compares the code without separators, case-insensitively.
      if (!/^[A-Z0-9]{8}$/i.test(request.code.replace(/[^A-Za-z0-9]/g, ""))) return refusal("invalid_pairing_code", "invalid pairing code");
      if (!/^http:\/\/(127\.0\.0\.1|100\.\d+\.\d+\.\d+|[a-z0-9.-]+\.ts\.net)(:\d+)?\/?$/i.test(request.url)) return refusal("peer_url_insecure", "peer url insecure");
      // Like a mistyped port: nothing listens there.
      if (!/:24270\/?$/.test(request.url)) return refusal("peer_unreachable", "peer unreachable");
      const label = request.label || "joined";
      if (peers.some((p) => p.label === label)) return refusal("peer_already_active", "a peer with this label already exists");
      const id = `ci-${Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}`;
      const p = peer(id, label, label.toUpperCase(), "linux", { urls: [request.url.replace(/\/$/, "")] });
      peers.push(p);
      emitChanged(id, "paired");
      return { ok: true, value: clone(p) };
    },
    async confirmOwnerPair(peerId: string, epoch: string) {
      await pairDelay();
      const r = confirmAt(ownerPair.atLocal, peerId, PAIR_REMOTE, epoch);
      if (r.ok) emitChanged(peerId, "updated");
      return r;
    },
    async applyPeerOwnHost(peerId: string, source?: string) {
      await pairDelay();
      if (PAIR_FAIL === "preset") return ownerLocalOnly("peerPair");
      const r = ownHostAt(ownerPair.atLocal, peerId, PAIR_REMOTE, source);
      if (r.ok) emitChanged(peerId, "updated");
      return r;
    },
    ...(PAIR_REVERT
      ? {
          async revertPeerOwnHost(peerId: string, body: OwnHostRevertBody) {
            await pairDelay();
            const r = revertAt(ownerPair.atLocal, peerId, PAIR_REMOTE, body);
            if (r.ok) emitChanged(peerId, "updated");
            return r;
          },
        }
      : {}),
    // r337 upgrade-owner-pair on this machine (A): commit with workstation's token completes both sides.
    async upgradeOwnerPair(peerId: string, body: OwnerPairUpgradeBody): Promise<PeerResult<{ epoch: string; upgradeToken?: string; confirmed?: boolean }>> {
      await pairDelay();
      if (!ownerPair.atLocal || !ownerPair.atRemote || peerId !== PAIR_REMOTE) return refusal("peer_not_found", "no such peer");
      if (!PAIR_SCENE?.endsWith("-upgrade")) return refusal("peer_feature_unsupported", "peer.owner-pair-upgrade.v1 not negotiated");
      if (body.phase !== "commit") return refusal("invalid_request", "this mock prepares on workstation");
      const mismatch = upgradeMismatch(body.epoch);
      if (mismatch) return mismatch;
      if (!ownerPair.offer || ownerPair.offer !== `${body.epoch}:${body.upgradeToken}`) return refusal("owner_pair_upgrade_token_invalid", "token invalid or expired");
      ownerPair.offer = null;
      Object.assign(ownerPair.atLocal, { ownerPairEpoch: body.epoch, ownerPairConfirmed: true, ownerPairUpgradePendingEpoch: null });
      Object.assign(ownerPair.atRemote, { ownerPairEpoch: body.epoch, ownerPairConfirmed: true, ownerPairUpgradePendingEpoch: null });
      (globalThis as { __cutexMockOwnerPaired?: boolean }).__cutexMockOwnerPaired = true;
      emitChanged(peerId, "updated");
      ownerPair.emitRemote("updated");
      return { ok: true, value: { epoch: body.epoch, confirmed: true } };
    },
    async patchPeer(peerId: string, body: PeerPatch): Promise<PeerResult<PeerView>> {
      const p = PAIR_SCENE !== null && peerId === PAIR_REMOTE ? ownerPair.atLocal : find(peerId);
      if (!p) return refusal("peer_not_found", "no such peer");
      if (body.enabled === true && pairedHere()) return ownerLocalOnly("peerEnable");
      if (body.label !== undefined && !LABEL.test(body.label)) return refusal("invalid_request", "label must match ^[a-z0-9-]{1,32}$");
      if (body.label !== undefined && peers.some((x) => x !== p && x.label === body.label)) return refusal("invalid_request", "label already used");
      applyPatch(p, body);
      withEffective(p);
      emitChanged(peerId, "updated");
      return { ok: true, value: clone(p) };
    },
    async deletePeer(peerId: string): Promise<PeerResult<{ removed: boolean }>> {
      const i = peers.findIndex((p) => p.id === peerId);
      if (i < 0) return refusal("peer_not_found", "no such peer");
      peers.splice(i, 1);
      delete inflight[peerId];
      emitChanged(peerId, "removed");
      return { ok: true, value: { removed: true } };
    },
    async peerInflight(peerId: string) {
      return clone(inflight[peerId] ?? []);
    },
    peerTellUsage: async (id: string, query?: PeerUsageQuery) => usage(PAIR_SCENE && id === PAIR_REMOTE ? ownerPair.atLocal : find(id), query),
    async peerAgents(peerId: string) {
      await new Promise((r) => setTimeout(r, 250));
      const p = find(peerId);
      const a = agents[peerId] ?? { fetchedAt: p?.state === "online" ? new Date().toISOString() : null, agents: [] };
      if (p?.state === "online") a.fetchedAt = new Date().toISOString();
      return clone(a);
    },
    async peerAudit(peerId: string) {
      const p = find(peerId);
      return p ? audit(p) : [];
    },
    async patchPeersSettings(patch: Partial<PeersSettings>): Promise<PeerResult<GlobalSettings>> {
      if (patch.enabled === true && pairedHere()) return ownerLocalOnly("peersEnable");
      Object.assign(settings, patch);
      return { ok: true, value: hostSettingsView(core) };
    },
  };
}

/**
 * The other SSH hosts. workstation (switch to it in the host menu) answers its own list (paired with host-a) and refuses
 * every write with `loopback_only`, as a cutex does when the desktop reaches it over a non-loopback link: the page
 * learns that from the first refusal and turns read-only. alpha (never reachable in the mock) has host-a unpaired.
 */
function remoteApi(hostId: string, emitHost: (method: string, params: Record<string, unknown>) => void) {
  const refused = async () => refusal("loopback_only", "peer administration requires a loopback Management connection");
  // Its record of HOST-A carries HOST-A's own instance id (PAIR_LOCAL), so a refusal's 去设置 lands on that row (review of 4ea9dbfb4 P3-5).
  const own: PeerView[] = hostId.includes("ae3e")
    ? [peer(PAIR_LOCAL, "host-a", "HOST-A", "windows", { state: "removedByPeer", enabled: false, lastError: { code: "unpaired", message: "removed on this host", details: {} } })]
    : [peer(PAIR_LOCAL, "host-a", "HOST-A", "windows", { inflight: { outbound: 2, inbound: 2 }, policy: { inbound: { exports: [{ all: true }], accept: true, review: "ifTargetWider", assumedCaps: { sandbox: "workspace-write", networkAccess: false, unrestrictedServices: false }, maxOpenAsks: 20, asksPerHour: 60 }, outbound: { visibility: "all" } } })];
  const pairing = PAIR_SCENE !== null && hostId === PAIR_HOST;
  const refuseWrites = !hostId.includes("ae3e") && !pairing;
  if (pairing) {
    own.splice(0);
    ownerPair.emitRemote = (reason) => emitHost("cutex/peers/changed", { peerId: PAIR_LOCAL, reason });
  }
  const pairWrites = {
    async addPeer(request: { url: string; code: string; label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<PeerView>> {
      await pairDelay();
      if (PAIR_FAIL === "join") return refusal("peer_unreachable", "connect to http://100.101.102.103:24270 timed out after 5 s");
      if (!ownerPair.invite || request.sameOwnerInstanceId !== PAIR_LOCAL) return refusal("invalid_pairing_code", "invalid pairing code");
      const epoch = ownerPair.invite;
      ownerPair.invite = null;
      const negotiated = [...FEATURES, "pa.scope-sync.v1", "pa.communications.v1"];
      ownerPair.atRemote = peer(PAIR_LOCAL, "host-a", "HOST-A", "windows", { urls: [request.url], ownerPairEpoch: epoch, ownerPairConfirmed: false, features: { declared: negotiated, negotiated } });
      ownerPair.atLocal = peer(PAIR_REMOTE, "workstation", "WORKSTATION", "linux", { ownerPairEpoch: epoch, ownerPairConfirmed: false, features: { declared: negotiated, negotiated } });
      emitChanged(PAIR_REMOTE, "paired");
      ownerPair.emitRemote("paired");
      return { ok: true, value: clone(ownerPair.atRemote) };
    },
    async confirmOwnerPair(peerId: string, epoch: string) {
      await pairDelay();
      const r = confirmAt(ownerPair.atRemote, peerId, PAIR_LOCAL, epoch);
      if (r.ok) ownerPair.emitRemote("updated");
      return r;
    },

    async applyPeerOwnHost(peerId: string, source?: string) {
      await pairDelay();
      const r = ownHostAt(ownerPair.atRemote, peerId, PAIR_LOCAL, source);
      if (r.ok) ownerPair.emitRemote("updated");
      return r;
    },
    ...(PAIR_REVERT
      ? {
          async revertPeerOwnHost(peerId: string, body: OwnHostRevertBody) {
            await pairDelay();
            const r = revertAt(ownerPair.atRemote, peerId, PAIR_LOCAL, body);
            if (r.ok) ownerPair.emitRemote("updated");
            return r;
          },
        }
      : {}),
    async patchPeersSettings(): Promise<PeerResult<GlobalSettings>> {
      return { ok: true, value: { peers: { ...settings, enabled: true } } as GlobalSettings };
    },
    // r337 upgrade-owner-pair on workstation (B): prepare issues a short-lived token for this epoch; nothing changes yet.
    async upgradeOwnerPair(peerId: string, body: OwnerPairUpgradeBody): Promise<PeerResult<{ epoch: string; upgradeToken?: string; confirmed?: boolean }>> {
      await pairDelay();
      if (!ownerPair.atRemote || !ownerPair.atLocal || peerId !== PAIR_LOCAL) return refusal("peer_not_found", "no such peer");
      if (!PAIR_SCENE?.endsWith("-upgrade")) return refusal("peer_feature_unsupported", "peer.owner-pair-upgrade.v1 not negotiated");
      if (body.phase !== "prepare") return refusal("invalid_request", "commit goes to the other host");
      const mismatch = upgradeMismatch(body.epoch);
      if (mismatch) return mismatch;
      const token = uuid().replace(/-/g, "");
      ownerPair.offer = `${body.epoch}:${token}`;
      return { ok: true, value: { epoch: body.epoch, upgradeToken: token } };
    },
  };
  return {
    async peers() {
      return { peers: clone([...own, ...(pairing && ownerPair.atRemote ? [ownerPair.atRemote] : [])].map(withEffective)) };
    },
    async peerInflight() {
      return [];
    },
    peerTellUsage: async (id: string, query?: PeerUsageQuery) => usage(pairing && id === PAIR_LOCAL ? ownerPair.atRemote : own.find(x => x.id === id), query),
    async peerAgents() {
      return { fetchedAt: new Date().toISOString(), agents: [{ cutexSessionId: "lead", name: "Lead", short: "lead00", status: "idle", runtime: "codex" }] } as PeerAgents;
    },
    async peerAudit(peerId: string) {
      const p = own.find((x) => x.id === peerId);
      return p ? audit(p) : [];
    },
    ...(refuseWrites
      ? { createPeerInvite: refused, addPeer: refused, patchPeer: refused, deletePeer: refused, patchPeersSettings: refused }
      : {
          async patchPeer(peerId: string, body: PeerPatch): Promise<PeerResult<PeerView>> {
            const p = pairing && peerId === PAIR_LOCAL ? ownerPair.atRemote : own.find((x) => x.id === peerId);
            if (!p) return refusal("peer_not_found", "no such peer");
            return { ok: true, value: clone(applyPatch(p, body)) };
          },
          ...(pairing ? pairWrites : {}),
        }),
  };
}

// ?mh&ownerPair=paired&peerLimits — Alden sends to workstation. Limit ids belong to the receiver.
function usage(p: PeerView | null | undefined, query?: PeerUsageQuery) {
  if (!p || LEGACY_REVIEW) return null;
  const row = (senderSessionId: string, senderName: string | null, messages: number, wakes: number) => {
    const limit = (kind: "asksPerHour" | "tellWakesPerHour", count: number) => {
      const max = p.policy.inbound[kind] ?? 60;
      const retryAfterSecs = count >= max ? 420 : 0;
      return { kind, count, limit: max, senderSessionId, peerId: p.id, scope: "peerSender" as const, windowSecs: 3600, retryAfterSecs,
        resetAt: retryAfterSecs ? new Date(Date.now() + retryAfterSecs * 1000).toISOString() : null };
    };
    return { senderSessionId, senderName, rateLimit: limit("asksPerHour", messages), wakeRateLimit: limit("tellWakesPerHour", wakes) };
  };
  const rows = [row("alden", "Alden", 60, 60), row("kai", "Kai", 11, 4)];
  if (query?.senderSessionId) return rows.find(r => r.senderSessionId === query.senderSessionId) ?? row(query.senderSessionId, null, 0, 0);
  return { rateLimits: rows, truncated: false };
}

function limitThread() {
  const one = usage(ownerPair.atRemote, { senderSessionId: "alden" });
  if (!one || !("rateLimit" in one)) return null;
  const result = { peerId: PAIR_REMOTE, host: "workstation", retryAfterSecs: 420 };
  const call = (id: string, tool: string, args: object, data: object) => ({
    type: "mcpToolCall", id, server: "cutex", tool, status: "completed", arguments: args,
    result: { content: [{ type: "text", text: JSON.stringify({ ...result, ...data }) }], structuredContent: null },
  });
  const refusal = { ok: false, status: "no_write", code: "peer_rate_limited", rateLimit: one.rateLimit };
  return { thread: { id: "thread-alden", turns: [{ id: "peer-limits", status: "completed", items: [
    { type: "userMessage", id: "limit-request", content: [{ type: "text", text: "请让工作站上的同事核对今天的测试结果。" }] },
    call("wake", "agent_tell", { to: "Kai@workstation", wake: true, text: "请查看今天的测试报告。" }, { ok: true, remote: true,
      deliveryKind: "note", wakeDowngraded: true, wakeDowngradedReason: "rate_limited", wakeRateLimit: one.wakeRateLimit }),
    call("tell", "agent_tell", { to: "Kai@workstation", text: "请补充兼容性测试结果。" }, refusal),
    call("delegate", "agent_delegate", { target: "Kai@workstation", title: "核对测试结果", text: "请复查未通过的用例。" }, refusal),
  ] }] } };
}

export const mock: ModuleMock = {
  thread: sessionId => sessionId === "alden" && PAIR_QUERY.has("peerLimits") ? limitThread() : null,
  api: (core) => localApi(core),
  remote: (hostId, emitHost) => remoteApi(hostId, emitHost),
  settings: () => ({ peers: { ...settings } }),
  features: { new: ["peers", "peers-v2", "cross-host-asks", "cross-host-tell-wake", ...(PAIR_SCENE !== null ? [OWNER_PAIR_FEATURE, PEER_OWN_HOST_FEATURE] : []), ...(PAIR_REVERT ? [PEER_OWN_HOST_REVERT_FEATURE] : []), ...(PAIR_SCENE?.endsWith("-upgrade") ? [OWNER_PAIR_UPGRADE_PEER_FEATURE] : []), ] },
  start(core) {
    if (core.legacy) return;
    emitChanged = (peerId, reason) => core.emitHost("cutex/peers/changed", { peerId, reason });
    // The unreachable peer's outbox grows now and then (an event carries no view: the page refetches).
    setInterval(() => {
      const gpu = peers.find((p) => p.id === GPU_BOX);
      if (!gpu || gpu.state !== "unreachable") return;
      gpu.outboxPending = (gpu.outboxPending ?? 0) + 1;
      gpu.nextProbeAt = new Date(Date.now() + 40_000).toISOString();
      emitChanged(GPU_BOX, "outbox");
    }, 20_000);
  },
};
