// @vitest-environment jsdom
// Sandbox / approval for the ACP runtimes (owner 2026-12-04: Kimi agents were created with no sandbox / approval).
// New-agent form: 继承默认值 until the owner picks, only picked fields sent, only where the host takes them (lib/acpPermissions).
// Composer: Kimi / DSH get a permission menu saving the session's pair through cutex/session/defaults/update.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const sessionAction = vi.fn(async () => ({}));
const notify = vi.fn();
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ sessionAction, notify }) } }));
import { ACP_CREATE_PERMISSIONS_FEATURE, acpCreateLaunch, acpDefaultsPatch, acpPermissionFields, acpPresetOf, acpSessionPair, acpSessionPermissionsEditable } from "../src/renderer/src/lib/acpPermissions";
import { permissionFallbackText } from "../src/renderer/src/lib/permissionFallback";
import { permissionFallbackOf } from "../src/shared/createAbandon";
import { AcpPermissionMenu, GeminiApprovalMenu } from "../src/renderer/src/components/AcpPermissionMenu";

const NEW = new Set([ACP_CREATE_PERMISSIONS_FEATURE]);
const OLD = new Set<string>();

describe("create-time fields", () => {
  it("Kimi always; DSH and Gemini only on a host with the create fix; Gemini has no sandbox choice", () => {
    expect(acpPermissionFields("kimi", OLD)).toEqual({ sandboxes: ["read-only", "workspace-write", "danger-full-access"], approval: true });
    expect(acpPermissionFields("dsh", OLD)).toBeNull();
    expect(acpPermissionFields("antigravity", OLD)).toBeNull();
    expect(acpPermissionFields("dsh", NEW)?.sandboxes).toHaveLength(3);
    expect(acpPermissionFields("antigravity", NEW)).toEqual({ sandboxes: [], approval: true });
  });

  it("继承默认值 sends nothing; a pick is sent; an old host gets today's request", () => {
    const base = { model: "deepseek-pro" };
    const none = { sandbox: null, approval: null };
    expect(acpCreateLaunch(base, none, acpPermissionFields("dsh", NEW))).toEqual(base);
    expect(acpCreateLaunch(undefined, none, acpPermissionFields("kimi", OLD))).toBeUndefined();
    expect(acpCreateLaunch(base, { sandbox: "read-only", approval: "never" }, acpPermissionFields("dsh", NEW))).toEqual({ ...base, sandbox: "read-only", approvalPolicy: "never" });
    expect(acpCreateLaunch(base, { sandbox: null, approval: "on-request" }, acpPermissionFields("kimi", OLD))).toEqual({ ...base, approvalPolicy: "on-request" });
    // Old host: DSH takes neither (it would refuse unsupported_launch_option).
    expect(acpCreateLaunch(base, { sandbox: "read-only", approval: "never" }, acpPermissionFields("dsh", OLD))).toEqual(base);
    // Gemini: approval only, never a sandbox.
    expect(acpCreateLaunch(undefined, { sandbox: "read-only", approval: "never" }, acpPermissionFields("antigravity", NEW))).toEqual({ approvalPolicy: "never" });
  });

  it("permissionFallback: read from the create response, shown in plain words, unknown text as cutex wrote it", () => {
    expect(permissionFallbackOf("  x  ")).toBe("x");
    expect(permissionFallbackOf("")).toBeNull();
    expect(permissionFallbackOf(3)).toBeNull();
    expect(permissionFallbackOf("a".repeat(900))).toHaveLength(500);
    const t = (k: string) => `T:${k}`;
    expect(permissionFallbackText("Claude uses its Default mode and native tool approval. Claude does not provide a workspace sandbox.", t)).toBe("T:permissionFallback.claudeWorkspace");
    expect(permissionFallbackText("Antigravity uses its native Default mode. Cutex applies the approval policy to requests sent by the runtime. Antigravity does not provide a Cutex workspace sandbox.", t)).toBe("T:permissionFallback.antigravity");
    expect(permissionFallbackText("Something new.", t)).toBe("Something new.");
  });
});

describe("session pair", () => {
  it("editable: Kimi always, DSH with the fix, nothing else", () => {
    expect(acpSessionPermissionsEditable("kimi", OLD)).toBe(true);
    expect(acpSessionPermissionsEditable("dsh", OLD)).toBe(false);
    expect(acpSessionPermissionsEditable("dsh", NEW)).toBe(true);
    expect(acpSessionPermissionsEditable(null, NEW)).toBe(false);
  });

  it("reads the saved pair and names it", () => {
    expect(acpSessionPair(null)).toEqual({ sandbox: null, approval: null });
    expect(acpSessionPair({ sandboxMode: "bogus", approvalPolicy: "never" })).toEqual({ sandbox: null, approval: "never" });
    expect(acpPresetOf({ sandbox: null, approval: null })).toBe("default");
    expect(acpPresetOf({ sandbox: "danger-full-access", approval: "never" })).toBe("full");
    expect(acpPresetOf({ sandbox: "workspace-write", approval: "on-request" })).toBe("workspace");
    expect(acpPresetOf({ sandbox: "read-only", approval: "on-request" })).toBe("readOnly");
    expect(acpPresetOf({ sandbox: "workspace-write", approval: "never" })).toBe("custom");
    expect(acpDefaultsPatch({ sandbox: "read-only", approval: "on-request" })).toEqual({ sandboxMode: "read-only", approvalPolicy: "on-request" });
  });
});

describe("composer menu", () => {
  let root: Root, host: HTMLDivElement;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); sessionAction.mockClear(); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });
  const session = (defaults: Record<string, unknown> | null) => ({ cutexSessionId: "k", revision: 7, runtimeDefaults: defaults }) as never;

  it("saves the picked pair with the session's revision and says it applies at the next start", async () => {
    act(() => root.render(h(AcpPermissionMenu, { hostId: "local", sessionId: "k", session: session(null), runtime: "kimi" })));
    const trigger = host.querySelector("[data-acp-permission=kimi]")!;
    expect(trigger.textContent).toBe("acpPermission.default");
    act(() => (trigger.closest("button") as HTMLButtonElement).click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("acpPermission.nextStart");
    expect(text).toContain("acpPermission.kimiNote");
    const readOnly = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("acpPermission.hint.readOnly"))!;
    await act(async () => readOnly.click());
    expect(sessionAction).toHaveBeenCalledWith("k", "cutex/session/defaults/update", { patch: { sandboxMode: "read-only", approvalPolicy: "on-request" }, expectedRevision: 7 }, "local");
  });

  it("shows the saved preset (DSH); 完全访问 is marked as a warning", () => {
    act(() => root.render(h(AcpPermissionMenu, { hostId: "local", sessionId: "d", session: session({ sandboxMode: "danger-full-access", approvalPolicy: "never" }), runtime: "dsh" })));
    const trigger = host.querySelector("[data-acp-permission=dsh]")!;
    expect(trigger.textContent).toBe("composer.mode.full");
    expect(trigger.className).toContain("text-warn");
  });

  // Owner 2026-12-10: 「Gemini 工具许可」 did nothing. Gemini writes only approvalPolicy (no workspace sandbox).
  // Owner 2026-12-10 (「gemini 这个最难看」): the chip is the mode word alone, like Codex / Claude; 无工作区沙箱 is in the hover.
  it("Gemini: the mode word alone (no prefix, no orange suffix), the rest in the hover; saves only approvalPolicy, says 下次上线生效", async () => {
    act(() => root.render(h(GeminiApprovalMenu, { hostId: "local", sessionId: "g", session: session({ sandboxMode: "workspace-write", approvalPolicy: "never" }), noSandbox: true })));
    const trigger = host.querySelector("[data-acp-permission=antigravity]")!;
    expect(trigger.getAttribute("data-gemini-approval")).toBe("never");
    expect(trigger.textContent).toBe("antigravity.approval.never");
    expect(trigger.className).toContain("text-warn");
    expect(trigger.hasAttribute("data-acp-no-sandbox")).toBe(true);
    const tip = trigger.closest("[data-tip]")?.getAttribute("data-tip") ?? "";
    expect(tip).toContain("antigravity.permission.tip");
    expect(tip).toContain("antigravity.approval.noSandboxNote");
    act(() => (trigger.closest("button") as HTMLButtonElement).click());
    expect(document.body.textContent).toContain("antigravity.approval.nextOnline");
    const ask = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("antigravity.approval.hint.onRequest"))!;
    await act(async () => ask.click());
    expect(sessionAction).toHaveBeenCalledWith("g", "cutex/session/defaults/update", { patch: { approvalPolicy: "on-request" }, expectedRevision: 7 }, "local");
  });

  it("Gemini: an approval value this app does not know is shown as is; none saved reads 按新建默认值", () => {
    act(() => root.render(h(GeminiApprovalMenu, { hostId: "local", sessionId: "g", session: session({ approvalPolicy: "on-failure" }), noSandbox: false })));
    const trigger = host.querySelector("[data-acp-permission=antigravity]")!;
    expect(trigger.textContent).toContain("on-failure");
    expect(trigger.hasAttribute("data-acp-no-sandbox")).toBe(false);
    expect(trigger.className).not.toContain("text-warn");
    act(() => root.render(h(GeminiApprovalMenu, { hostId: "local", sessionId: "g", session: session(null), noSandbox: false })));
    expect(host.querySelector("[data-acp-permission=antigravity]")!.textContent).toContain("antigravity.approval.unset");
  });
});
