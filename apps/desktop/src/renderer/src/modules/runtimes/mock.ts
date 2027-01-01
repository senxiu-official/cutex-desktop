// Mock `GET /v2/runtimes` (cutex runtimes-view, shape assumed in shared/runtimes.ts) for the
// renderer preview: the native releases the runtime-packages mock pins its outdated agents to
// (r47 – r50) and the Claude runtimes. Not under `?legacy` (the section then says 需要升级 cutex).
import { RUNTIMES_FEATURE, RUNTIME_PRUNE_FEATURE, RUNTIME_PRUNE_UNDO_FEATURE, RUNTIME_UPGRADE_ARCHIVED_FEATURE, type RuntimePruneReference, type RuntimePrunePlan, type RuntimePruneResult, type RuntimesWire, type RuntimesWireAgent } from "../../../../shared/runtimes";
import { mockGeminiSignInChecked, mockRuntimeSetup, mockRuntimeSetupAction } from "./mock.setup";
import { ANTIGRAVITY_SETUP_FEATURE } from "../../../../shared/runtimeSetup";
import type { ModuleMock } from "../../dev/mockTypes";
import { ACP_REPIN_FEATURE, type AcpRepinFlavor, type AcpRepinPending, type AcpRepinResult, type AcpRuntimeView } from "../../../../shared/acpRepin";
import { ANTIGRAVITY_PROFILES_FEATURE, ANTIGRAVITY_RUNTIME_FEATURE, type AntigravityState, type AntigravityStatus } from "../../../../shared/antigravity";
import { CLAUDE_RUNTIME_DISPLAY_VERSION_FEATURE } from "../../../../shared/claudeRepin";

// r308 `?agy[=signedOut|verificationRequired|cliMissing|componentMissing|unknown|unavailable]`: the host's Google
// Antigravity sign-in (`/v2/antigravity/status`; default ready). Refresh re-observes; `unknown` then reads signedOut.
// The same query drives the Antigravity Profiles of dev/mockProfileVariants. Never a real Google login.
const AGY_QUERY = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const AGY = AGY_QUERY.has("agy") || AGY_QUERY.has("runtimeAcpEva");
const AGY_MODE = (AGY_QUERY.get("agy") || "ready") as AntigravityState;
const AGY_MODELS: AntigravityStatus["models"] = [
  { id: "gemini-3.5-pro", displayName: "Gemini 3.5 Pro", inputModalities: ["text", "image"], supportedReasoningEfforts: ["low", "medium", "high"], defaultReasoningEffort: "high", isDefault: true },
  { id: "gemini-3.5-flash", displayName: "Gemini 3.5 Flash", inputModalities: ["text"], supportedReasoningEfforts: [], defaultReasoningEffort: null, isDefault: false },
];
const agyStatus: AntigravityStatus = {
  contractVersion: 1, status: AGY_MODE,
  observedAt: AGY_MODE === "unknown" ? null : new Date(Date.now() - 12 * 60_000).toISOString(),
  cliVersion: AGY_MODE === "cliMissing" || AGY_MODE === "componentMissing" ? null : "1.4.0",
  tier: AGY_MODE === "ready" ? "g1-pro-tier" : null,
  models: AGY_MODE === "ready" ? AGY_MODELS : [],
};

// cutex r309 `claude-runtime-display-version` in the preview: claude-rN reads 2.1.(312+N)-rN with CLI / SDK versions;
// `?claudeDisplayOld` is an older host (no capability, no fields). The same rule is in the runtimes and agent-config mocks.
const CLAUDE_DISPLAY_OLD = typeof location !== "undefined" && new URLSearchParams(location.search).has("claudeDisplayOld");
const CLAUDE_DISPLAY_FEATURES: string[] = CLAUDE_DISPLAY_OLD ? [] : [CLAUDE_RUNTIME_DISPLAY_VERSION_FEATURE];

function mockClaudeDisplay(release: string | null | undefined): { displayVersion?: string; cliVersion?: string; sdkVersion?: string } {
  const n = Number(/^claude-r(\d+)/.exec(release ?? "")?.[1]);
  if (CLAUDE_DISPLAY_OLD || !Number.isFinite(n) || !release) return {};
  return { displayVersion: `2.1.${312 + n}-r${n}`, cliVersion: `2.1.${312 + n}`, sdkVersion: `0.2.${170 + n}` };
}

const agents = (...names: string[]): RuntimesWireAgent[] => names.map((name) => ({ cutexSessionId: `cutex.${name.toLowerCase()}-7f3a`, name }));
const root = "/mnt/data/Projects/Cutex";

const VIEW: RuntimesWire = {
  hostId: "host-a",
  native: [
    { release: "r50", version: "0.160.0-r50", path: `${root}/cute-codex/.local/releases/r50/codex`, selected: true, agents: agents("Rei", "Ritsuko", "Gendo", "Fuyutsuki", "Maya", "Hikari", "Toji", "Kensuke") },
    { release: "r49", version: "0.160.0-r49", path: `${root}/cute-codex/.local/releases/r49/codex`, agents: agents("Beta", "Mari", "Misato") },
    { release: "r48", version: "0.160.0-r48", path: `${root}/cute-codex/.local/releases/r48/codex`, agents: agents("Kaji") },
    { release: "r47", version: "0.160.0-r47", path: "D:\Apps\cutex\cutex-20260916-r91\codex.exe", missing: true, agents: agents("Shinji") },
    { release: "r46", version: "0.160.0-r46", path: `${root}/cute-codex/.local/releases/r46/codex`, agents: [] },
  ],
  claude: [
    { release: "claude-r5", path: "D:/Apps/cutex/runtimes/claude-r5", selected: true, agents: agents("Kaworu", "Pen Pen", "Sakura") },
    { release: "claude-r4", path: "D:/Apps/cutex/runtimes/claude-r4", agents: agents("Yui") },
    { release: "claude-r3", path: "D:/Apps/cutex/runtimes/claude-r3", agentCount: 0 },
    { release: "claude-r2", path: "D:/Apps/cutex/runtimes/claude-r2", agentCount: 0 },
    { release: "claude-r1", path: "D:/Apps/cutex/runtimes/claude-r1", agentCount: 0 },
  ],
};

const ACP_REPIN_Q = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const ACP_EVA = ACP_REPIN_Q.has("runtimeAcpEva");
const ACP_REPIN = ACP_REPIN_Q.has("acpRepin") || ACP_EVA;
/** `?runtimeAcpEva&undo`: the same host after cutex's runtime-prune-undo-v1 (who keeps what, undo-only versions, real sizes). */
const ACP_UNDO = ACP_EVA && ACP_REPIN_Q.has("undo");
const ACP_REPIN_MODE = ACP_REPIN_Q.get("acpRepin") || "idle";
const ACP_CHANGES: Record<AcpRepinFlavor, string> = { kimi: "kimi_full_access_requests_approval", dsh: "dsh_workspace_commands_refused", antigravity: "antigravity_full_access_auto_approves" };
const ACP_BACK: Record<AcpRepinFlavor, string> = { kimi: "kimi_full_access_uses_yolo", dsh: "dsh_workspace_commands_use_native_policy", antigravity: "antigravity_full_access_refuses_tools" };
const acpPins = new Map<string, { flavor: AcpRepinFlavor; current: string; previous: string | null; pending: AcpRepinPending | null; settleAt: number }>();
function acpPin(id: string) {
  let pin = acpPins.get(id);
  if (!pin) {
    const flavor: AcpRepinFlavor = id.includes("dsh") ? "dsh" : id.includes("agy") || id.includes("antigravity") ? "antigravity" : "kimi";
    pin = { flavor, current: `${flavor}-r1`, previous: null, pending: null, settleAt: 0 };
    acpPins.set(id, pin);
  }
  if (pin.pending && pin.pending.state !== "failed" && Date.now() >= pin.settleAt) {
    if (ACP_REPIN_MODE === "rolledBack") pin.pending = { ...pin.pending, state: "failed", error: { code: "acp_repin_failed_rolled_back", message: "the new adapter did not start; the old one is back", causeCode: "adapter_start_failed", rollbackCode: null } };
    else { pin.previous = pin.current; pin.current = pin.pending.release; pin.pending = null; }
  } else if (pin.pending && pin.pending.state === "waitingForIdle" && Date.now() >= pin.settleAt - 2000) pin.pending = { ...pin.pending, state: "restarting" };
  return pin;
}
function acpView(id: string): AcpRuntimeView {
  const pin = acpPin(id);
  const next = `${pin.flavor}-r2`;
  const changes = ACP_REPIN_Q.has("acpChanges");
  return {
    cutexSessionId: id, flavor: pin.flavor, current: { release: pin.current, missing: false },
    selected: { release: next, approvalChanges: changes && pin.current !== next ? [ACP_CHANGES[pin.flavor]] : [] },
    previous: pin.previous ? { release: pin.previous, approvalChanges: changes ? [ACP_BACK[pin.flavor]] : [] } : null,
    selectedError: null, upgradeAvailable: pin.current !== next && !pin.pending, pending: pin.pending,
  };
}

// `?runtimeAcpEva` (host-a, 2026-12-26; components in jobs/mock.ts): the directories under components/<runtime>/ on that
// day. cutex sizes no directory in its plan (bytes 0, estimated). Gemini r1 / r3 are kept only by the two agents' ACP repin
// undo records, which cutex r350 reports as plain `pinned`.
const ACP_EVA_ROWS: [kind: string, release: string, blockedReasons: string[]][] = [
  ["antigravity", "antigravity-r1-source-ec199bdf83c9", ["pinned"]], ["antigravity", "antigravity-r3-source-c2818e0307e6", ["pinned"]],
  ["antigravity", "antigravity-r10-source-ac32c847bd87", ["selected"]],
  ["dsh", "dsh-r10-source-69c04c89ffb5", []], ["dsh", "dsh-r3", []], ["dsh", "dsh-r6", []], ["dsh", "dsh-r11-source-e1d6f050d7e3", ["selected"]],
  ["kimi", "kimi-r15-source-78bff3909402", ["selected"]],
];
const ACP_UNDO_REFS: Record<string, RuntimePruneReference[]> = {
  "antigravity-r1-source-ec199bdf83c9": [{ cutexSessionId: "eva", name: "Eva", archived: false, via: "undo" }],
  "antigravity-r3-source-c2818e0307e6": [{ cutexSessionId: "lead", name: "Lead", archived: false, via: "undo" }],
  "antigravity-r10-source-ac32c847bd87": [{ cutexSessionId: "eva", name: "Eva", archived: false, via: "pin" }, { cutexSessionId: "lead", name: "Lead", archived: false, via: "pin" }],
};
const ACP_EVA_PLAN: RuntimePrunePlan["versions"] = ACP_EVA_ROWS.map(([kind, release, blockedReasons]) => {
  const undo = ACP_UNDO && kind === "antigravity" && blockedReasons[0] === "pinned";
  const reasons = undo ? ["pinned", "repin_undo", "undo_only"] : blockedReasons;
  const refs = ACP_UNDO_REFS[release] ?? [];
  return {
    id: `opaque:${kind}:${release}`, kind: kind as RuntimePrunePlan["versions"][number]["kind"], release,
    bytes: ACP_UNDO ? 18_400_000 + release.length * 100_000 : 0, bytesEstimated: !ACP_UNDO, canPrune: !reasons.length, blockedReasons: reasons,
    ...(ACP_UNDO ? { references: refs, referenceCount: refs.length } : {}),
  };
});

export const mock: ModuleMock = {
  selectedRuntimeVersion: (name) => mockRuntimeSetup().components.find((c) => c.name === name)?.selectedVersion ?? null,
  features: { new: [...(AGY_QUERY.has("geminiSetup") && !AGY_QUERY.has("oldSetup") ? [ANTIGRAVITY_SETUP_FEATURE] : []), ...(ACP_REPIN ? [ACP_REPIN_FEATURE] : []), ...(ACP_UNDO ? [RUNTIME_PRUNE_UNDO_FEATURE, RUNTIME_UPGRADE_ARCHIVED_FEATURE] : []), RUNTIMES_FEATURE, RUNTIME_PRUNE_FEATURE, ...CLAUDE_DISPLAY_FEATURES, ...(AGY ? [ANTIGRAVITY_PROFILES_FEATURE, ...(AGY_MODE !== "componentMissing" ? [ANTIGRAVITY_RUNTIME_FEATURE] : [])] : [])] },
  api: (core) => {
    const deleted = new Set<string>();
    async function rawRuntimes(): Promise<RuntimesWire> {
      await new Promise((r) => setTimeout(r, 150));
      if (AGY_QUERY.has("runtimePrivacy")) return {
        ...structuredClone(VIEW),
        native: [{ release: "r86", version: "0.177.3-r86", selected: true }],
        managedTelemetry: { native: "off", claude: "unknown", antigravity: "unknown", kimi: "unknown", dsh: "unknown" },
      };
      // SHA-only selected native build, matching backend-upgrade's host summary.
      if (new URLSearchParams(location.search).get("nativeUnknown") === "1") return {
        ...structuredClone(VIEW),
        native: [
          { release: "dddddddddddd", version: null, sha256Prefix: "dddddddddddd", selected: true, agents: agents("Rei", "Ritsuko", "Maya") },
          ...structuredClone(VIEW.native ?? []).map(r => ({ ...r, selected: false })),
        ],
      } satisfies RuntimesWire;
      if (new URLSearchParams(location.search).has("runtimeArchived")) return {
        hostId: "host-a",
        native: [
          { release: "r260", version: "0.160.0-r52.4", selected: true, agents: [{ cutexSessionId: "eva", name: "Eva" }, { cutexSessionId: "lead", name: "Lead" }] },
          { release: "r241", version: "0.160.0-r52.3", agents: [{ cutexSessionId: "old1", name: "old-refactor" }] },
        ],
        claude: [
          { release: "claude-r42", selected: true, agents: [{ cutexSessionId: "mika", name: "Mika" }] },
          { release: "claude-r35", agents: [{ cutexSessionId: "sora", name: "Sora" }, { cutexSessionId: "old3", name: "atlas-v1" }] },
          { release: "claude-r29", agents: [{ cutexSessionId: "old2", name: "AUTO_old-migration" }, { cutexSessionId: "old4", name: "AUTO_spike-ws" }, { cutexSessionId: "old5", name: "proto-spike" }] },
        ],
      } satisfies RuntimesWire;
      // host-a on 2026-11-15 (owner screenshot): point releases labelled by their kit folder (r260 …), an unregistered
      // build in r177, bare upstream versions, 20-name samples of larger pins, Claude labels ending in a SHA, and a
      // cleanup plan that does not answer (`runtimeEvaCounts`: the backend sends the exact active / archived counts).
      if (new URLSearchParams(location.search).has("runtimeEva")) {
        const counts = new URLSearchParams(location.search).has("runtimeEvaCounts");
        // The sample of a mostly archived version starts with the mock's archived agents (old1–old5), as on EVA.
        const retired = ["old1", "old2", "old3", "old4", "old5"];
        // A pin list of up to 20 names is the whole list: its archived ones can only be the mock's five.
        const pin = (prefix: string, count: number, wanted: number, archived = count <= 20 ? Math.min(wanted, retired.length) : wanted) => ({
          agents: Array.from({ length: Math.min(count, 20) }, (_, i) => i < Math.min(archived, retired.length)
            ? { cutexSessionId: retired[i]!, name: retired[i]! }
            : { cutexSessionId: `${prefix}-${i}`, name: `${prefix}-${String(i).padStart(2, "0")}` }),
          agentCount: count,
          ...(counts ? { activeAgentCount: count - archived, archivedAgentCount: archived } : {}),
        });
        // `runtimeVerifyPending` (cutex r286): the background digest check has not reached r177 and claude-r43 yet.
        const checking = new URLSearchParams(location.search).has("runtimeVerifyPending") ? { verificationPending: true } : {};
        return {
          hostId: "host-a",
          native: [
            { release: "r61", version: "0.167.0-r61", sha256Prefix: "440628367347", selected: true, ...pin("eva", 149, 0) },
            { release: "0.167.0", version: "0.167.0", sha256Prefix: "681108cde75c", ...pin("old-a", 84, 80) },
            { release: "0.164.0", version: "0.164.0", sha256Prefix: "6d4413910a8b", ...pin("old-b", 69, 66) },
            { release: "r260", version: "0.160.0-r52.4", ...pin("old-c", 16, 16) },
            { release: "r241", version: "0.160.0-r52.3", ...pin("old-d", 19, 17) },
            { release: "r238", version: "0.160.0-r52.2", ...pin("old-e", 1, 1) },
            { release: "r52", version: "0.160.0-r52", ...pin("old-f", 3, 3) },
            { release: "r51", version: "0.160.0-r51", agents: [] },
            { release: "r49", version: "0.160.0-r49", ...pin("old-g", 1, 1) },
            { release: "r47", version: "0.160.0-r47", ...pin("old-h", 7, 7) },
            { release: "r177", version: null, sha256Prefix: "ecf43c49808f", path: "r177/codex-app-server.exe", ...pin("orphan", 2, 0), ...checking },
          ],
          claude: [
            { release: "claude-r47-source-bd71c6c1e579", selected: true, ...pin("cl-a", 54, 0) },
            { release: "claude-r43", ...pin("cl-b", 22, 20), ...checking },
            { release: "claude-r42-source-ab14892ee600", ...pin("cl-c", 89, 85) },
          ],
        } satisfies RuntimesWire;
      }
      // EVA 2026-12-01 (owner screenshot): r71 current, old versions only archived Maids pin (fold into one row), 19
      // unreferenced, and two builds both called 0.164.0. `runtimeFoldPlanError`: every plan read answers 503.
      if (new URLSearchParams(location.search).has("runtimeFold")) {
        const split = (prefix: string, active: number, archived: number) => ({
          agents: Array.from({ length: Math.min(active + archived, 20) }, (_, i) => ({ cutexSessionId: `${prefix}-${i}`, name: `${prefix}-${String(i).padStart(2, "0")}` })),
          agentCount: active + archived, activeAgentCount: active, archivedAgentCount: archived,
        });
        const archivedOnly = [69, 68, 63, 62, 60, 59, 58, 57, 56, 55, 54, 52, 49, 47].map((n, i) => ({ release: `r${n}`, version: `0.${n >= 63 ? 170 : 167}.0-r${n}`, ...split(`old-r${n}`, 0, 1 + (i % 4)) }));
        const unreferenced = Array.from({ length: 19 }, (_, i) => ({ release: `r${46 - i}`, version: `0.160.0-r${46 - i}`, agents: [] }));
        return {
          hostId: "host-a",
          native: [
            { release: "r71", version: "0.172.0-r71", sha256Prefix: "71aa02c3d4e5", selected: true, ...split("eva", 121, 40) },
            { release: "r70", version: "0.172.0-r70", ...split("lag", 2, 3) },
            { release: "0.164.0", version: "0.164.0", sha256Prefix: "6d4413910a8b", ...split("up-a", 1, 4) },
            { release: "r53", version: "0.164.0", sha256Prefix: "a19c0e52f7d3", ...split("up-b", 0, 2) },
            ...archivedOnly,
            ...unreferenced,
          ],
          claude: [
            { release: "claude-r48", selected: true, ...split("cl", 54, 6) },
            // `runtimeInUse`: active agents still on two old Claude versions (owner 2026-12-09).
            ...[47, 46, 45, 43, 42].map(n => ({ release: `claude-r${n}`, ...split(`cl-r${n}`, new URLSearchParams(location.search).has("runtimeInUse") && n >= 46 ? n - 43 : 0, 2) })),
            ...[41, 40, 39].map(n => ({ release: `claude-r${n}`, agents: [] })),
          ],
        } satisfies RuntimesWire;
      }
      if (new URLSearchParams(location.search).has("runtimeGroups")) return {
        hostId: "host-a",
        native: [
          { release: "r260", version: "0.160.0-r52.4", selected: true, agents: agents("Rei", "Ritsuko", "Maya") },
          { release: "r241", version: "0.160.0-r52.3", agents: agents("Mari") },
          { release: "r238", version: "0.160.0-r52.2", missing: true, agents: agents("Shinji") },
          ...[177, 52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 38, 37, 36, 35].map(n => ({ release: `r${n}`, version: `0.160.0-r${n}`, agents: [] })),
        ],
        claude: [
          { release: "claude-r29", selected: true, agents: agents("Kaworu", "Pen Pen", "Sakura") },
          { release: "claude-r28", agents: agents("Yui") },
          { release: "claude-r27", agentCount: 0 },
        ],
      } satisfies RuntimesWire;
      return structuredClone(VIEW);
    }
    async function runtimePrunePlan(): Promise<RuntimePrunePlan> {
      // EVA's plan read never answered (study 2026-11-15); `runtimeEvaPlan` lets it answer.
      const q = new URLSearchParams(location.search);
      if (q.has("runtimeEva") && !q.has("runtimeEvaPlan")) return new Promise<RuntimePrunePlan>(() => {});
      if (q.has("runtimeFoldPlanError")) { await new Promise(r => setTimeout(r, 300)); throw new Error("runtime_prune_unavailable: runtime cleanup could not establish current authority; refresh and retry"); }
      const view = await rawRuntimes();
      const versions: RuntimePrunePlan["versions"] = [];
      for (const kind of ["native", "claude"] as const) for (const entry of view[kind] ?? []) {
        const blockedReasons = entry.selected ? ["selected"] : entry.missing ? ["unmanaged"] : (entry.agents?.length || entry.agentCount) ? ["pinned"] : entry.release === "claude-r27" ? ["rollback"] : entry.release === "r177" ? ["inspection_failed"] : [];
        versions.push({ id: `opaque:${kind}:${entry.release}`, kind, release: entry.release, ...(entry.version ? { version: entry.version } : {}), bytes: kind === "native" ? 180_000_000 : 65_000_000, canPrune: blockedReasons.length === 0, blockedReasons });
      }
      // Discovered Claude directories need not appear in the session-pin view. Same release, two IDs.
      versions.push(
        // cutex B1: a directory whose size was not computed.
        { id: "opaque:claude:legacy-0", kind: "claude", release: "claude-r0", bytes: 0, bytesEstimated: true, canPrune: true, blockedReasons: [] },
        { id: "opaque:claude:component-0", kind: "claude", release: "claude-r0", bytes: 64_000_000, canPrune: true, blockedReasons: [] },
      );
      // cutex after r288: Claude processes it could not tie to a runtime (one started before an upgrade, one whose
      // session is unknown here, one without a session); the same host-wide copy on each blocked Claude item.
      // `?runtimeNoClaudeProcesses`: an older cutex (no field).
      if (!q.has("runtimeNoClaudeProcesses")) {
        const claudeProcessInspection = {
          unresolvedProcessCount: 23,
          processes: [{ pid: 41872, sessionId: "eva" }, { pid: 39120, sessionId: "cutex.5d0c41e2-9a7b-4c1e-8f3a-2b6d9e0a7c14" }, { pid: 40011 }],
          message: "Claude runtime cleanup waits until unresolved Claude processes restart.",
        };
        versions.push(
          { id: "opaque:claude:claude-r26", kind: "claude", release: "claude-r26", bytes: 66_000_000, canPrune: false, blockedReasons: ["claude_process_unresolved"], claudeProcessInspection },
          { id: "opaque:claude:claude-r25", kind: "claude", release: "claude-r25", bytes: 65_000_000, canPrune: false, blockedReasons: ["claude_process_unresolved"], claudeProcessInspection },
        );
      }
      if (ACP_EVA) versions.push(...ACP_EVA_PLAN);
      else for (const kind of ["dsh", "kimi"] as const) for (const n of [3, 2, 1]) versions.push({ id: `opaque:${kind}:${n}`, kind, release: `${kind}-r${n}`, bytes: 12_000_000, canPrune: n === 1, blockedReasons: n === 3 ? ["selected"] : n === 2 ? ["rollback"] : [] });
      return { versions: versions.filter(v => !deleted.has(v.id)).map(v => v.kind === "claude" ? { ...v, ...mockClaudeDisplay(v.release) } : v) };
    }
    return {
      async runtimeSetup(query) { return mockRuntimeSetup(query); },
      async runtimeSetupAction(action, body) { return mockRuntimeSetupAction(action, body); },
      async antigravityStatus() {
        await new Promise((r) => setTimeout(r, 150));
        return core.legacy || !AGY ? null : structuredClone(agyStatus);
      },
      async refreshAntigravityStatus() {
        await new Promise((r) => setTimeout(r, 700));
        if (core.legacy || !AGY) return { ok: false as const, error: { code: "not_found", message: "404 not_found" } };
        if (agyStatus.status === "unknown") agyStatus.status = "signedOut";
        mockGeminiSignInChecked(agyStatus.status);
        if (agyStatus.status !== "componentMissing") agyStatus.observedAt = new Date().toISOString();
        return { ok: true as const, status: structuredClone(agyStatus) };
      },
      async runtimes() {
        const view = await rawRuntimes();
        view.claude = view.claude?.map(v => ({ ...v, ...mockClaudeDisplay(v.release) }));
        for (const kind of ["native", "claude"] as const) view[kind] = view[kind]?.filter(v => !deleted.has(`opaque:${kind}:${v.release}`));
        return view;
      },
      runtimePrunePlan,
      cancelRuntimePrunePlan() {},
      async pruneRuntimes(ids, options): Promise<RuntimePruneResult> {
        if (!ids.length || ids.length > 100) throw new Error("Expected 1–100 runtime IDs");
        const plan = await runtimePrunePlan();
        // discardUndo (runtime-prune-undo-v1): an undo-only version is released first, then deleted like the others.
        const released = new Set(options?.discardUndo ? plan.versions.filter(v => ids.includes(v.id) && v.blockedReasons.includes("undo_only")).map(v => v.id) : []);
        const results: RuntimePruneResult["results"] = ids.map(id => {
          const found = plan.versions.find(v => v.id === id);
          const version = found && released.has(id) ? { ...found, canPrune: true, blockedReasons: [] } : found;
          // The preview exercises authority changing between GET and POST, and partial I/O failure.
          const reason = !version ? "not_found" : !version.canPrune ? version.blockedReasons[0] : version.release === "claude-r2" ? "pinned" : version.release === "claude-r1" ? "io_error" : version.release === "r46" ? "running" : null;
          if (reason) return { id, status: reason === "io_error" ? "failed" : "refused", freedBytes: 0, reason };
          deleted.add(id);
          // The host measures what it deletes, also where the plan did not compute the size.
          return { id, status: "deleted", freedBytes: version!.bytesEstimated ? 32_000_000 : version!.bytes, ...(released.has(id) ? { undoDiscarded: true } : {}) };
        });
        return { freedBytes: results.reduce((n, r) => n + r.freedBytes, 0), results };
      },
      // r329 acp-runtime-repin (docs/acp-runtime-repin.md), `?acpRepin[=applied|idle|rolledBack|failed]` (default idle):
      // every Kimi / DSH / Gemini agent is on <flavor>-r1 and is offered <flavor>-r2. applied: moves at once; idle: deferred,
      // done ~4 s later; rolledBack: deferred, then failed with acp_repin_failed_rolled_back; failed: refused at once.
      // `&acpChanges`: the preview reports approval changes (the confirmation). Undo (back to r1) always applies.
      async acpRuntime(sessionId: string): Promise<AcpRuntimeView> {
        await new Promise((r) => setTimeout(r, 120));
        if (!ACP_REPIN) throw new Error("404 not_found: unknown route");
        return acpView(sessionId);
      },
      async repinAcpRuntime(sessionId: string, target: string, requestId?: string): Promise<AcpRepinResult> {
        await new Promise((r) => setTimeout(r, 250));
        const pin = acpPin(sessionId);
        if (pin.pending) return { ok: false, error: { code: "acp_repin_in_progress", message: "a repin is in progress" } };
        const back = target === pin.previous;
        if (!back && ACP_REPIN_MODE === "failed") return { ok: false, error: { code: "acp_repin_refused", message: "the session cannot be repinned" } };
        const previous = pin.current;
        if (back || ACP_REPIN_MODE === "applied") { pin.previous = pin.current; pin.current = target; return { ok: true, done: { result: { outcome: "applied", previous, target }, runtime: acpView(sessionId) } }; }
        pin.pending = { requestId: requestId ?? "mock", release: target, requestedAt: new Date().toISOString(), state: "waitingForIdle", reason: "online", error: null };
        pin.settleAt = Date.now() + 4000;
        return { ok: true, done: { result: { outcome: "deferred", previous, target }, runtime: acpView(sessionId) } };
      },
    };
  },
};
