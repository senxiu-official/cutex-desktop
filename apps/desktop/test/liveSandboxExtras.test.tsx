// Composer permission menu → network / extra writable directories of a running agent (cutex
// `session-sandbox-extras`): shown only with the capability, on a Codex agent whose live sandbox is
// workspace-write; the mock cutex stores the values and pushes them to the live thread.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SESSION_SANDBOX_EXTRAS_FEATURE } from "../src/shared/ipc";
import { patchedSandboxPolicy, sandboxExtrasOf, type SandboxPolicy } from "../src/renderer/src/dev/mockSandboxExtras";
import { effectivePermissions, liveExtrasApply } from "@cutex-desktop/cutex-client/permissions";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
import { en } from "../src/renderer/src/i18n/en";
import { enAU } from "../src/renderer/src/i18n/en-AU";

vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
const fx = vi.hoisted(() => ({ state: { daemon: { kind: "disconnected" }, hosts: null } as Record<string, unknown> }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {},
  apiFor: () => ({}),
  bridge: {},
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
}));
vi.mock("../src/renderer/src/lib/remoteMode", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFolderPickBlocked: () => false,
}));

// The components at the top (their mocks above are hoisted), not inside the tests: loading LiveSandboxExtras there
// cost its test up to 2.4 s alone and timed it out (5 s) under the full suite's load; the mock's feature lists too.
const { PermissionDetail } = await import("../src/renderer/src/components/PermissionDetail");
const { LiveSandboxExtras } = await import("../src/renderer/src/components/LiveSandboxExtras");
const { MOCK_NEW_FEATURES, MOCK_BASE_FEATURES } = await import("../src/renderer/src/dev/mockFeatures");

const workspace = (extra: Record<string, unknown> = {}) =>
  ({ approvalPolicy: "on-request", approvalsReviewer: "auto_review", sandboxPolicy: { type: "workspaceWrite", writableRoots: ["/srv/data"], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false, ...extra } }) as never;

describe("liveExtrasApply", () => {
  it("needs the capability, a Codex agent, a live thread and workspace-write", () => {
    const base = { feature: true, claude: false, online: true, settings: workspace() };
    expect(liveExtrasApply(base)).toBe(true);
    expect(liveExtrasApply({ ...base, feature: false })).toBe(false); // older cutex: controls hidden
    expect(liveExtrasApply({ ...base, claude: true })).toBe(false);
    expect(liveExtrasApply({ ...base, online: false })).toBe(false);
    expect(liveExtrasApply({ ...base, settings: { approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } } as never })).toBe(false);
    expect(liveExtrasApply({ ...base, settings: { approvalPolicy: "on-request", sandboxPolicy: { type: "readOnly", networkAccess: false } } as never })).toBe(false);
    expect(liveExtrasApply({ ...base, settings: null })).toBe(false);
  });
});

describe("menu footer", () => {
  it("PermissionDetail drops the network / directory lines when the controls show them", async () => {
    const effective = effectivePermissions(workspace())!;
    const plain = renderToStaticMarkup(h(PermissionDetail, { effective }));
    expect(plain).toContain("composer.effective.network.off");
    expect(plain).toContain("/srv/data");
    const editable = renderToStaticMarkup(h(PermissionDetail, { effective, editable: true }));
    expect(editable).toContain("composer.effective.approvals.autoReview");
    expect(editable).not.toContain("composer.effective.network");
    expect(editable).not.toContain("composer.effective.roots");
  });

  it("LiveSandboxExtras shows the network switch, the directories with an add button and the next-turn note", async () => {
    const html = renderToStaticMarkup(h(LiveSandboxExtras, { hostId: "local", sessionId: "eva", network: true, roots: ["/srv/data"] }));
    expect(html).toContain("launch.network");
    expect(html).toMatch(/aria-checked="true"|checked=""/);
    expect(html).toContain("/srv/data");
    expect(html).toContain("launch.addRoot");
    expect(html).toContain("composer.live.nextTurn");
  });

  it("ships the strings in zh-CN, zh-Hant-CN, en and en-AU", () => {
    for (const key of ["composer.live.title", "composer.live.networkHint", "composer.live.nextTurn", "composer.live.stored", "composer.live.failed"] as const) {
      for (const catalog of [zhCN, zhHantCN, en, enAU] as Record<string, string>[]) expect(catalog[key], key).toBeTruthy();
    }
    expect(zhCN["composer.live.failed"]).toContain("{error}");
  });
});

describe("mock cutex", () => {
  it("advertises the capability only on a current cutex", async () => {
    expect(MOCK_NEW_FEATURES).toContain(SESSION_SANDBOX_EXTRAS_FEATURE);
    expect(MOCK_BASE_FEATURES).not.toContain(SESSION_SANDBOX_EXTRAS_FEATURE);
  });

  // The rules on their own (dev/mockSandboxExtras), without loading the whole preview bridge: loading it ran past the
  // 5 s limit on EVA (review 867bb04a7).
  it("stores network / directories of a workspace agent and refuses unsafe or meaningless changes", () => {
    // A workspace-write agent (the preview's "eva" on the gamma profile).
    let policy: SandboxPolicy = { type: "workspaceWrite", networkAccess: true, writableRoots: [] };
    const before = sandboxExtrasOf("eva", "gamma", policy);
    expect(before).toMatchObject({ editable: true, sandbox: "workspace-write", networkAccess: true, writableRoots: [] });
    policy = patchedSandboxPolicy(before, policy, { networkAccess: false, writableRoots: ["/srv/data/", "/srv/data"] });
    expect(sandboxExtrasOf("eva", "gamma", policy)).toMatchObject({ networkAccess: false, writableRoots: ["/srv/data"] });
    expect(policy.type).toBe("workspaceWrite");
    const now = sandboxExtrasOf("eva", "gamma", policy);
    expect(() => patchedSandboxPolicy(now, policy, { writableRoots: ["relative"] })).toThrow(/absolute/);
    expect(() => patchedSandboxPolicy(now, policy, { writableRoots: ["/home/alex/.cutex/runtime"] })).toThrow(/cutex home/);
    expect(patchedSandboxPolicy(now, policy, { writableRoots: ["C:/data/"] }).writableRoots).toEqual(["C:/data"]);
    // A full-access agent: nothing to adjust.
    const full = sandboxExtrasOf("no-such-agent", "omega", { type: "dangerFullAccess" });
    expect(full).toMatchObject({ editable: false, sandbox: "danger-full-access", reason: "sandbox_not_workspace_write" });
    expect(() => patchedSandboxPolicy(full, undefined, { networkAccess: true })).toThrow(/workspace-write/);
    // A Claude agent: its own rules.
    const claude = sandboxExtrasOf("sora", "claude", undefined);
    expect(claude).toMatchObject({ editable: false, reason: "unsupported_runtime" });
    expect(() => patchedSandboxPolicy(claude, undefined, { networkAccess: true })).toThrow(/Claude agents/);
  });
});
