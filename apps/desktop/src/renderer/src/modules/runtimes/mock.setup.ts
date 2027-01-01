// Mock cutex runtime setup (runtime-setup-v1 + runtime-setup-onboarding-v1; cutex docs/contracts/runtime-setup-v1.md),
// answering as main's DaemonService does. Native is installed; Claude, Google (Antigravity) and Kimi need their signed
// component; Google also needs Google's `agy`, found by 重新检测 (as if the owner had just installed it). The index starts
// unchecked and the desktop refreshes it. Installs step through download (bytes) → verify → unpack → select.
//   ?setupV1Only        runtime-setup-v1 without the onboarding extension (no requirements[]: asked per option)
//   ?setupClaudeUpdate  Claude has no public offer: component_requires_cutex_update
//   ?setupInstallFail   the first install of each component fails (component_download_failed)
//   ?setupAgyMissing    重新检测 still does not find `agy`
//   ?setupIndexDown     the index refresh fails (component_index_unavailable)
//   ?setupInstalled=claude-runtime,kimi-runtime   these start installed (with this desktop's receipt: 撤销安装 shows)
//   ?setupUninstall=in_use_by_agents|in_use_unlisted|version_busy|version_changed|upgrade_blocked|unavailable|unknown_code
//                       撤销安装 is refused (409; unavailable = 503 component_unavailable) with that code;
//                       incomplete | late_in_use: the operation unselects, then fails (uninstall_incomplete | in_use_by_agents);
//                       late_busy: the operation fails before unselecting (version_busy), the component stays selected
import type { ComponentResult } from "../../../../shared/components";
import { readRuntimeSetup, readUninstallBlock, type RuntimeSetup, type SetupRequest, type AntigravityPaths } from "../../../../shared/runtimeSetup";

const q = () => new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const runtimeCardSetupScenario = q().get("runtimeCardSetup");

// ?geminiSetup=missing|dependencies|incompatible|downloaded|selected|login|verify|ready|withdrawn|rejected
// with ?agy=unknown and ?runtimeCardSetup=manifest. Add oldSetup for the 0.2.10 wire format.
const gemini = q().get("geminiSetup");
const old = q().has("oldSetup");
const google = "antigravity-runtime";
let stage = gemini;
// The next setup read reflects the host's explicit sign-in check.
export function mockGeminiSignInChecked(status: string): void {
  if (stage === "selected" && status === "signedOut") stage = "login";
}

let manifestRejected = false;
let paths: AntigravityPaths = {};
interface Comp { name: string; installed: boolean; version: string; size: number; kinds: string[]; offered: boolean; deps: { id: string; ready: boolean; url: string | null }[] }

const comps: Record<string, Comp> = {
  native: { name: "native", installed: true, version: "r327", size: 0, kinds: ["chatgpt", "apiKey"], offered: false, deps: [] },
  "claude-runtime": { name: "claude-runtime", installed: false, version: "claude-r66", size: 38_400_000, kinds: ["claude"], offered: true, deps: [] },
  "antigravity-runtime": { name: "antigravity-runtime", installed: false, version: runtimeCardSetupScenario ? "antigravity-r10" : "antigravity-r9", size: runtimeCardSetupScenario ? 52921 : 12_700_000, kinds: ["antigravity"], offered: true, deps: [{ id: "agy", ready: false, url: "https://antigravity.google/docs/cli/tutorial/" }] },
  "kimi-runtime": { name: "kimi-runtime", installed: false, version: "kimi-r5", size: 9_100_000, kinds: ["kimi"], offered: true, deps: [{ id: "node", ready: true, url: "https://nodejs.org/en/download" }] },
  "dsh-runtime": { name: "dsh-runtime", installed: false, version: "dsh-r12", size: 7_900_000, kinds: ["dsh"], offered: true, deps: [{ id: "node", ready: true, url: "https://nodejs.org/en/download" }] },
};

if (gemini) {
  const c = comps[google]!;
  c.version = "antigravity-r11";
  c.installed = ["selected", "login", "verify", "ready"].includes(gemini);
  c.deps[0]!.ready = c.installed || gemini === "downloaded";
  c.deps.push({ id: "node", ready: true, url: null }, { id: "npmPackages", ready: true, url: null });
}

if (q().has("runtimeAcpEva")) for (const name of ["antigravity-runtime", "kimi-runtime", "dsh-runtime"]) {
  comps[name]!.installed = true;
  for (const d of comps[name]!.deps) d.ready = true;
}

const startInstalled = (q().get("setupInstalled") ?? "").split(",").filter((name) => comps[name]);
for (const name of startInstalled) comps[name]!.installed = true;
if (startInstalled.length && typeof localStorage !== "undefined") {
  // This desktop installed them from 开始使用 (lib/setupInstallReceipts' format, for the mock host).
  const receipts = { local: Object.fromEntries(startInstalled.map((name) => [name, comps[name]!.version])) };
  localStorage.setItem("cutex-desktop.setupInstalls", JSON.stringify(receipts));
}

let indexStatus: "notChecked" | "ready" | "unavailable" = runtimeCardSetupScenario === "blocked" ? "unavailable"
  : (runtimeCardSetupScenario || startInstalled.length) && !q().has("setupIndexCold") ? "ready" : "notChecked";
let indexOp: { id: string; at: number } | null = null;
interface MockOp { id: string; name: string; action: "install" | "uninstall" | "detect"; at: number; fail: boolean; version?: string; code?: string; keep?: boolean }
let op: MockOp | null = null;
let lastEnded: (MockOp & { state: string; needsUser?: boolean }) | null = null;
const failedOnce = new Set<string>();
let seq = 0;

const INSTALL_MS = 5000;
const STEPS: [number, string][] = [[0.6, "download"], [0.75, "verify"], [0.9, "unpack"], [1, "select"]];

function settle(now: number): void {
  if (indexOp && now - indexOp.at > 1200) {
    indexStatus = runtimeCardSetupScenario === "blocked" || q().has("setupIndexDown") ? "unavailable" : "ready";
    indexOp = null;
  }
  if (op && op.action === "install" && now - op.at > INSTALL_MS) {
    const needsUser = (!!runtimeCardSetupScenario || !!gemini) && op.name === "antigravity-runtime" && comps[op.name]!.deps.some((d) => !d.ready);
    if (!op.fail && !needsUser) comps[op.name]!.installed = true;
    if (gemini && op.name === google && !op.fail) stage = needsUser ? "dependencies" : "selected";
    lastEnded = { ...op, state: op.fail ? "failed" : "done", needsUser };
    op = null;
  }
  if (op && op.action === "uninstall" && now - op.at > 1500) {
    if (!op.keep) comps[op.name]!.installed = false;
    lastEnded = { ...op, state: op.fail ? "failed" : "done" };
    op = null;
  }
  if (op && op.action === "detect" && now - op.at > 1500) {
    const c = comps[op.name];
    if (c && !q().has("setupAgyMissing")) for (const d of c.deps) d.ready = true;
    if (gemini && op.name === google && c?.deps.every((d) => d.ready)) stage = "downloaded";
    lastEnded = { ...op, state: "done" };
    op = null;
  }
}

function operationJson(now: number): unknown {
  if (op) {
    const f = Math.min(1, (now - op.at) / (op.action === "install" ? INSTALL_MS : 1500));
    const step = op.action === "install" ? STEPS.find(([edge]) => f <= edge)?.[1] ?? "select" : op.action === "uninstall" ? "remove" : "detect";
    const size = comps[op.name]!.size;
    return { id: op.id, name: op.name, action: op.action, state: "running", step, error: null, errorCode: null, startedAt: new Date(op.at).toISOString(), finishedAt: null, ...(op.action === "install" ? { downloadedBytes: Math.round(Math.min(1, f / 0.6) * size), totalBytes: size } : {}) };
  }
  if (lastEnded) {
    const failed = lastEnded.state === "failed";
    const c = comps[lastEnded.name]!;
    if (lastEnded.action === "uninstall") {
      return { id: lastEnded.id, name: lastEnded.name, action: "uninstall", version: lastEnded.version, source: "publicRuntimeSetup", state: lastEnded.state, step: null,
        error: !failed ? null : lastEnded.code === "in_use_by_agents" ? "agents or their upgrade undo records still use this runtime version (pinned)" : lastEnded.code === "version_busy" ? "this runtime version cannot be removed now (running)" : `${c.name} is no longer selected, but its files were not removed (io_error); runtime cleanup can remove them`,
        errorCode: failed ? lastEnded.code ?? "uninstall_incomplete" : null,
        startedAt: new Date(lastEnded.at).toISOString(), finishedAt: new Date(now).toISOString(), ...(failed ? {} : { result: { name: c.name, version: lastEnded.version, freedBytes: c.size } }) };
    }
    const result = lastEnded.action === "detect" ? { outcome: c.deps.some((d) => !d.ready) ? "needsUser" : "ready", dependencies: depsJson(c) }
      : failed ? undefined
      : lastEnded.needsUser ? { version: c.version, outcome: "needsUser", selected: false, prepare: { needsUser: ["Set CUTEX_ANTIGRAVITY_CLI to the official agy executable on this host."] } }
      : { outcome: "selected", version: c.version, selected: true };
    return { id: lastEnded.id, name: lastEnded.name, action: lastEnded.action, state: lastEnded.state, step: null, error: failed ? "download interrupted (mock)" : null, errorCode: failed ? "component_download_failed" : null, startedAt: new Date(lastEnded.at).toISOString(), finishedAt: new Date(now).toISOString(), result };
  }
  return null;
}

const depsJson = (c: Comp) => c.deps.map((d) => ({ id: d.id, status: d.ready ? "ready" : "missing", reasonCode: d.ready ? null : "external_dependency_missing", instructionsUrl: d.url }));
const claudeUpdate = () => q().has("setupClaudeUpdate");

function componentJson(c: Comp): unknown {
  const offered = c.offered && !(c.name === "claude-runtime" && claudeUpdate()) && indexStatus === "ready";
  return {
    name: c.name, supported: true, installed: c.installed, selectedVersion: c.installed ? c.version : null, recommendedVersion: offered ? c.version : null,
    installable: offered && !c.installed, reasonCode: offered ? null : indexStatus === "notChecked" ? "component_index_not_checked" : indexStatus === "unavailable" ? "component_index_unavailable" : null, profileKinds: c.kinds, dependencies: depsJson(c),
    versions: offered ? [{ version: c.version, sizeBytes: c.size, installed: c.installed, signatureStatus: "indexVerified", installable: !c.installed }] : [],
  };
}

function requirementJson(profileKind: string, runtime: string, component: string, presetId: string | null = null): unknown {
  const c = comps[component]!;
  const issues: { code: string; dependency?: string }[] = [];
  if (!c.installed) {
    if (c.name === "native" || (c.name === "claude-runtime" && claudeUpdate())) issues.push({ code: "component_requires_cutex_update" });
    else {
      issues.push({ code: "component_missing" });
      if (indexStatus === "notChecked") issues.push({ code: "component_index_not_checked" });
      if (indexStatus === "unavailable") issues.push({ code: "component_index_unavailable" });
    }
  }
  for (const d of c.deps) if (!d.ready) issues.push({ code: stage === "incompatible" && c.name === google ? "external_dependency_incompatible" : "external_dependency_missing", dependency: d.id });
  return { profileKind, provider: presetId, runtime, component, status: issues.length ? "setupRequired" : "ready", issues, presetId, recommendedRuntime: runtime, canCreateProfile: true };
}

const API_PRESETS = ["deepseek", "moonshot", "glm", "gemini", "openrouter", "openai"];

export function mockRuntimeSetup(query?: { profileKind: string; runtime?: string } | null): RuntimeSetup {
  const now = Date.now();
  settle(now);
  const raw: Record<string, unknown> = {
    contractVersion: 1, platform: "windows-x64", managed: true,
    index: { status: indexStatus, channel: indexStatus === "ready" ? "stable" : null, sequence: indexStatus === "ready" ? 41 : null },
    indexOperation: indexOp ? { id: indexOp.id, name: null, action: "indexCheck", state: "running", step: "fetch", error: null }
      : runtimeCardSetupScenario === "blocked" ? { id: "op-index-failed", action: "indexCheck", state: "failed", errorCode: "component_index_failed", error: "The public component index could not be verified." } : null,
    operation: operationJson(now),
    components: Object.values(comps).map(componentJson),
    requirement: null,
  };
  const of = (kind: string): [string, string] => (kind === "claude" ? ["claude", "claude-runtime"] : kind === "antigravity" ? ["antigravity", "antigravity-runtime"] : kind === "kimi" ? ["kimi", "kimi-runtime"] : kind === "dsh" ? ["dsh", "dsh-runtime"] : ["codex", "native"]);
  if (query) {
    const [runtime, component] = of(query.profileKind);
    raw.requirement = requirementJson(query.profileKind, query.runtime ?? runtime, component);
  }
  if (!q().has("setupV1Only")) {
    raw.requirements = [
      requirementJson("chatgpt", "codex", "native"),
      requirementJson("claude", "claude", "claude-runtime"),
      requirementJson("antigravity", "antigravity", "antigravity-runtime"),
      requirementJson("kimi", "kimi", "kimi-runtime"),
      ...API_PRESETS.map((p) => requirementJson("apiKey", "codex", "native", p)),
    ];
  }
  if (q().has("runtimeAcpEva")) acpEvaSetup(raw);
  const setup = readRuntimeSetup(raw);
  if (gemini) {
    const c = setup.components.find((row) => row.name === google)!;
    const candidate = !["missing", "withdrawn", "rejected"].includes(stage!);
    if (gemini === "rejected" || gemini === "withdrawn") {
      c.installable = false;
      c.reasonCode = gemini === "rejected" ? "component_signature_invalid" : "component_version_yanked";
      c.versions = [];
      c.recommendedVersion = null;
    }
    if (c.versions[0]) {
      c.versions[0].installed = candidate;
      if (!old && runtimeCardSetupScenario === "manifest" && !manifestRejected) c.versions[0].signatureStatus = "manifestVerified";
    }
    if (!old) {
      c.downloadedVersion = candidate ? comps[google]!.version : null;
      c.setupStage = stage === "incompatible" ? "dependencies" : stage === "verify" ? "login" : candidate ? stage : "missing";
      c.loginStatus = stage === "verify" ? "verificationRequired" : stage === "login" ? "signedOut" : stage === "ready" ? "ready" : null;
      c.offerSource = c.versions.length ? runtimeCardSetupScenario === "manifest" && !manifestRejected ? "releaseManifest" : "componentIndex" : null;
      if (q().has("keepSelected") && !c.installed) c.selectedVersion = "antigravity-r9";
      for (const d of c.dependencies) {
        d.path = paths[d.id as keyof AntigravityPaths] ?? (d.id === "node" ? "D:\\Node\\node.exe" : d.id === "npmPackages" ? "D:\\deps" : null);
        if (d.id === "agy" && stage === "incompatible") Object.assign(d, { status: "incompatible", reasonCode: "external_dependency_incompatible", message: "Antigravity CLI changed since the accepted pin" });
      }
      if (setup.operation?.action === "detect" && setup.operation.name === google && setup.operation.dependencies) setup.operation.dependencies = c.dependencies;
    }
  }
  return setup;
}

/**
 * `?runtimeAcpEva` (HOST-A, 2026-12-26): the checked index is the private rehearsal channel (seq 3: DSH / Kimi only), so the
 * installed, selected and signed-in Gemini source build reports `component_not_offered` (cutex r350 runtime_setup/view.rs).
 */
function acpEvaSetup(raw: Record<string, unknown>): void {
  raw.index = { status: "ready", channel: "private-r269", sequence: 3 };
  raw.indexOperation = null;
  const selected: Record<string, string> = { "antigravity-runtime": "antigravity-r10-source-ac32c847bd87", "kimi-runtime": "kimi-r15-source-78bff3909402", "dsh-runtime": "dsh-r11-source-e1d6f050d7e3" };
  const channel: Record<string, string> = { "kimi-runtime": "kimi-r5", "dsh-runtime": "dsh-r6" };
  for (const c of raw.components as Record<string, unknown>[]) {
    const name = c.name as string;
    if (!selected[name]) continue;
    const offer = channel[name];
    Object.assign(c, { installed: true, selectedVersion: selected[name], recommendedVersion: offer ?? null, installable: !!offer, reasonCode: offer ? null : "component_not_offered",
      versions: offer ? [{ version: offer, sizeBytes: 68_820, installed: false, signatureStatus: "indexVerified", installable: true }] : [],
      dependencies: (c.dependencies as { id: string }[]).map((d) => ({ ...d, status: "ready", reasonCode: null })) });
    if (name === "antigravity-runtime") Object.assign(c, { setupStage: "ready", loginStatus: "ready", downloadedVersion: null, offerSource: null });
  }
}

const refuse = (status: number, code: string, message: string): ComponentResult => ({ ok: false, error: { status, code, message } });

/** 撤销安装 refused as cutex would (runtime-setup-uninstall-v1), with the details main reads (readUninstallBlock). */
function uninstallRefusal(c: Comp, scenario: string): ComponentResult | null {
  const refs = [
    { cutexSessionId: "cutex.5b1f0c9e-0000-4000-8000-000000000001", name: "Ari", archived: false, via: "pin" },
    { cutexSessionId: "cutex.5b1f0c9e-0000-4000-8000-000000000002", name: "Bo", archived: true, via: "pin" },
    { cutexSessionId: "cutex.5b1f0c9e-0000-4000-8000-000000000003", archived: false, via: "undo" },
  ];
  const block = (references: unknown[], referenceCount: number, blockedReasons: string[]) => readUninstallBlock({ references, referenceCount, blockedReasons })!;
  switch (scenario) {
    case "in_use_by_agents": return { ok: false, error: { status: 409, code: "in_use_by_agents", message: "agents or their upgrade undo records still use this runtime version (pinned, upgrade_undo)", uninstall: block(refs, 7, ["selected", "pinned", "upgrade_undo"]) } };
    case "in_use_unlisted": return refuse(409, "in_use_by_agents", "agents or their upgrade undo records still use this runtime version (pinned)");
    case "version_busy": return { ok: false, error: { status: 409, code: "version_busy", message: "this runtime version cannot be removed now (running)", uninstall: block([], 0, ["selected", "running"]) } };
    case "version_changed": return { ok: false, error: { status: 409, code: "version_changed", message: `${c.name} ${c.version} is no longer the only installed, selected version`, uninstall: readUninstallBlock({ selected: c.version, installed: [c.version, `${c.version}-next`] })! } };
    case "upgrade_blocked": return refuse(409, "upgrade_blocked", "another component operation is running");
    case "unavailable": return refuse(503, "component_unavailable", "the runtime reference fence was not free within 15 s");
    case "unknown_code": return refuse(409, "runtime_uninstall_quarantined", "the host keeps this version for review");
    default: return null;
  }
}

export function mockRuntimeSetupAction(action: "refresh" | "install" | "uninstall" | "detect", body: SetupRequest = {}): ComponentResult {
  const now = Date.now();
  settle(now);
  if (action === "refresh") {
    if (q().has("setupRefuse")) manifestRejected = true;
    indexOp ??= { id: `op-index-${++seq}`, at: now };
    return { ok: true, value: { id: indexOp.id, name: null, action: "indexCheck", state: "running", step: "fetch", error: null } };
  }
  const c = body.name ? comps[body.name] : undefined;
  if (!c) return refuse(404, "component_not_found", `no component ${body.name}`);
  if (op && op.name !== c.name) return refuse(409, "upgrade_blocked", "another component operation is running");
  if (gemini && c.name === google && q().has("setupRefuse") && !manifestRejected) return refuse(409, "component_not_in_release", "Release does not include the adapter.");
  if (action === "detect") {
    if (c.name === google && body.paths) paths = body.paths;
    if (!op) op = { id: `op-detect-${++seq}`, name: c.name, action: "detect", at: now, fail: false };
    return { ok: true, value: { id: op.id, name: c.name, action: "detect", state: "running", step: "detect", error: null } };
  }
  if (action === "uninstall") {
    if (c.name === "native") return refuse(409, "component_requires_cutex_update", "Native comes with the backend and cannot be uninstalled here");
    const scenario = q().get("setupUninstall") ?? "";
    const refused = uninstallRefusal(c, scenario);
    if (refused) return refused;
    if (!c.installed || body.version !== c.version) return { ok: false, error: { status: 409, code: "version_changed", message: "not the selected version", uninstall: readUninstallBlock({ selected: c.installed ? c.version : null, installed: c.installed ? [c.version] : [] }) ?? undefined } };
    const late = ({ incomplete: "uninstall_incomplete", late_in_use: "in_use_by_agents", late_busy: "version_busy" } as Record<string, string>)[scenario];
    if (!op) op = { id: `op-uninstall-${++seq}`, name: c.name, action: "uninstall", at: now, fail: !!late, version: c.version, code: late, keep: scenario === "late_busy" };
    return { ok: true, value: { id: op.id, name: c.name, action: "uninstall", state: "running", step: "remove", error: null } };
  }
  if (body.version !== c.version || indexStatus !== "ready") return refuse(409, "component_version_not_offered", `${body.version} is not offered`);
  if (!op) {
    const fail = q().has("setupInstallFail") && !failedOnce.has(c.name);
    if (fail) failedOnce.add(c.name);
    op = { id: `op-install-${++seq}`, name: c.name, action: "install", at: now, fail };
  }
  return { ok: true, value: { id: op.id, name: c.name, action: "install", state: "running", step: "download", error: null } };
}
