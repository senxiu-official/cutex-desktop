// Mock cutex runtime setup (runtime-setup-v1 + runtime-setup-onboarding-v1; cutex docs/contracts/runtime-setup-v1.md),
// answering as main's DaemonService does. Native is installed; Claude, Google (Antigravity) and Kimi need their signed
// component; Google also needs Google's `agy`, found by 重新检测 (as if the owner had just installed it). The index starts
// unchecked and the desktop refreshes it. Installs step through download (bytes) → verify → unpack → select.
//   ?setupV1Only        runtime-setup-v1 without the onboarding extension (no requirements[]: asked per option)
//   ?setupClaudeUpdate  Claude has no public offer: component_requires_cutex_update
//   ?setupInstallFail   the first install of each component fails (component_download_failed)
//   ?setupAgyMissing    重新检测 still does not find `agy`
//   ?setupIndexDown     the index refresh fails (component_index_unavailable)
import type { ComponentResult } from "../../../shared/components";
import { readRuntimeSetup, type RuntimeSetup } from "../../../shared/runtimeSetup";

const q = () => new URLSearchParams(typeof location === "undefined" ? "" : location.search);

interface Comp { name: string; installed: boolean; version: string; size: number; kinds: string[]; offered: boolean; deps: { id: string; ready: boolean; url: string | null }[] }

const comps: Record<string, Comp> = {
  native: { name: "native", installed: true, version: "r327", size: 0, kinds: ["chatgpt", "apiKey"], offered: false, deps: [] },
  "claude-runtime": { name: "claude-runtime", installed: false, version: "claude-r66", size: 38_400_000, kinds: ["claude"], offered: true, deps: [] },
  "antigravity-runtime": { name: "antigravity-runtime", installed: false, version: "antigravity-r9", size: 12_700_000, kinds: ["antigravity"], offered: true, deps: [{ id: "agy", ready: false, url: "https://antigravity.google/docs/cli/tutorial/" }] },
  "kimi-runtime": { name: "kimi-runtime", installed: false, version: "kimi-r5", size: 9_100_000, kinds: ["kimi"], offered: true, deps: [{ id: "node", ready: true, url: "https://nodejs.org/en/download" }] },
  "dsh-runtime": { name: "dsh-runtime", installed: false, version: "dsh-r12", size: 7_900_000, kinds: ["dsh"], offered: true, deps: [{ id: "node", ready: true, url: "https://nodejs.org/en/download" }] },
};

let indexStatus: "notChecked" | "ready" | "unavailable" = "notChecked";
let indexOp: { id: string; at: number } | null = null;
interface MockOp { id: string; name: string; action: "install" | "detect"; at: number; fail: boolean }
let op: MockOp | null = null;
let lastEnded: (MockOp & { state: string }) | null = null;
const failedOnce = new Set<string>();
let seq = 0;

const INSTALL_MS = 5000;
const STEPS: [number, string][] = [[0.6, "download"], [0.75, "verify"], [0.9, "unpack"], [1, "select"]];

function settle(now: number): void {
  if (indexOp && now - indexOp.at > 1200) {
    indexStatus = q().has("setupIndexDown") ? "unavailable" : "ready";
    indexOp = null;
  }
  if (op && op.action === "install" && now - op.at > INSTALL_MS) {
    if (!op.fail) comps[op.name]!.installed = true;
    lastEnded = { ...op, state: op.fail ? "failed" : "done" };
    op = null;
  }
  if (op && op.action === "detect" && now - op.at > 1500) {
    const c = comps[op.name];
    if (c && !q().has("setupAgyMissing")) for (const d of c.deps) d.ready = true;
    lastEnded = { ...op, state: "done" };
    op = null;
  }
}

function operationJson(now: number): unknown {
  if (op) {
    const f = Math.min(1, (now - op.at) / (op.action === "install" ? INSTALL_MS : 1500));
    const step = op.action === "install" ? STEPS.find(([edge]) => f <= edge)?.[1] ?? "select" : "detect";
    const size = comps[op.name]!.size;
    return { id: op.id, name: op.name, action: op.action, state: "running", step, error: null, errorCode: null, startedAt: new Date(op.at).toISOString(), finishedAt: null, ...(op.action === "install" ? { downloadedBytes: Math.round(Math.min(1, f / 0.6) * size), totalBytes: size } : {}) };
  }
  if (lastEnded) {
    const failed = lastEnded.state === "failed";
    return { id: lastEnded.id, name: lastEnded.name, action: lastEnded.action, state: lastEnded.state, step: null, error: failed ? "download interrupted (mock)" : null, errorCode: failed ? "component_download_failed" : null, startedAt: new Date(lastEnded.at).toISOString(), finishedAt: new Date(now).toISOString(), ...(lastEnded.action === "detect" ? { result: { dependencies: depsJson(comps[lastEnded.name]!) } } : {}) };
  }
  return null;
}

const depsJson = (c: Comp) => c.deps.map((d) => ({ id: d.id, status: d.ready ? "ready" : "missing", reasonCode: d.ready ? null : "external_dependency_missing", instructionsUrl: d.url }));
const claudeUpdate = () => q().has("setupClaudeUpdate");

function componentJson(c: Comp): unknown {
  const offered = c.offered && !(c.name === "claude-runtime" && claudeUpdate()) && indexStatus === "ready";
  return {
    name: c.name, supported: true, installed: c.installed, selectedVersion: c.installed ? c.version : null, recommendedVersion: offered ? c.version : null,
    installable: offered && !c.installed, reasonCode: null, profileKinds: c.kinds, dependencies: depsJson(c),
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
  for (const d of c.deps) if (!d.ready) issues.push({ code: "external_dependency_missing", dependency: d.id });
  return { profileKind, provider: presetId, runtime, component, status: issues.length ? "setupRequired" : "ready", issues, presetId, recommendedRuntime: runtime, canCreateProfile: true };
}

const API_PRESETS = ["deepseek", "moonshot", "glm", "gemini", "openrouter", "openai"];

export function mockRuntimeSetup(query?: { profileKind: string; runtime?: string } | null): RuntimeSetup {
  const now = Date.now();
  settle(now);
  const raw: Record<string, unknown> = {
    contractVersion: 1, platform: "windows-x64", managed: true,
    index: { status: indexStatus, channel: indexStatus === "ready" ? "stable" : null, sequence: indexStatus === "ready" ? 41 : null },
    indexOperation: indexOp ? { id: indexOp.id, name: null, action: "indexCheck", state: "running", step: "fetch", error: null } : null,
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
  return readRuntimeSetup(raw);
}

const refuse = (status: number, code: string, message: string): ComponentResult => ({ ok: false, error: { status, code, message } });

export function mockRuntimeSetupAction(action: "refresh" | "install" | "detect", body: { name?: string; version?: string } = {}): ComponentResult {
  const now = Date.now();
  settle(now);
  if (action === "refresh") {
    indexOp ??= { id: `op-index-${++seq}`, at: now };
    return { ok: true, value: { id: indexOp.id, name: null, action: "indexCheck", state: "running", step: "fetch", error: null } };
  }
  const c = body.name ? comps[body.name] : undefined;
  if (!c) return refuse(404, "component_not_found", `no component ${body.name}`);
  if (op && op.name !== c.name) return refuse(409, "upgrade_blocked", "another component operation is running");
  if (action === "detect") {
    if (!op) op = { id: `op-detect-${++seq}`, name: c.name, action: "detect", at: now, fail: false };
    return { ok: true, value: { id: op.id, name: c.name, action: "detect", state: "running", step: "detect", error: null } };
  }
  if (body.version !== c.version || indexStatus !== "ready") return refuse(409, "component_version_not_offered", `${body.version} is not offered`);
  if (!op) {
    const fail = q().has("setupInstallFail") && !failedOnce.has(c.name);
    if (fail) failedOnce.add(c.name);
    op = { id: `op-install-${++seq}`, name: c.name, action: "install", at: now, fail };
  }
  return { ok: true, value: { id: op.id, name: c.name, action: "install", state: "running", step: "download", error: null } };
}
