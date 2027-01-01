// @vitest-environment jsdom
// Owner decision 2026-12-10: who approves a Gemini agent's own tools — 「Cutex 接管」 (default) or 「agy 原生」 — in its
// rules panel, a one-time prompt after the owner's first message, 「agy · <mode>」 on the chip and 「由 agy 放行」 on a tool
// carrying approvedBy "agy" (the backend does not send it yet). Capability-gated;
// contract docs/acp-approval-authority.md (saved vs effective, pending, skip flag vs its target). The real
// store → preload → main path (no revision fence) is covered in hostActionsScope.test.ts.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const sessionAction = vi.fn(async (): Promise<unknown> => ({}));
const notify = vi.fn();
const patchSessionResource = vi.fn();
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ sessionAction, notify, patchSessionResource }) } }));
import { GEMINI_AUTHORITY_FEATURE, GEMINI_AUTHORITY_METHOD, geminiApprovalOf, approvedByAgy, geminiAuthorityParams, geminiAuthorityPromptDue, geminiAuthorityShown, geminiChoiceWaiting, geminiSkipWaiting, nativeChipText, nativeModeKey } from "../src/renderer/src/lib/geminiAuthority";
import { checkGeminiAuthorityParams } from "../src/shared/geminiAuthority";
import { SESSION_ACTION_METHODS } from "../src/shared/ipc";
import { GeminiAuthorityPanel, GeminiAuthorityPrompt } from "../src/renderer/src/components/GeminiAuthority";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const MODES = ["default", "accept-edits", "auto", "plan", "yolo-x"];
const NAMES = { "yolo-x": "Yolo X" };
const raw = (patch: Record<string, unknown> = {}) => ({ acpApproval: { authority: "cutex", authorityChosen: false, nativeSupported: true, nativeModes: MODES, nativeModeNames: NAMES, nativeMode: null, effectiveAuthority: "cutex", effectiveNativeMode: null, pending: false, skipPermissions: false, skipPermissionsPending: null, ...patch } });
const native = (patch: Record<string, unknown> = {}) => raw({ authority: "native", authorityChosen: true, nativeMode: "auto", effectiveAuthority: "native", effectiveNativeMode: "auto", ...patch });
const ON = new Set([GEMINI_AUTHORITY_FEATURE]);

describe("state and gate", () => {
  it("reads a well-formed state only; nothing on an older host, another runtime or a malformed one", () => {
    const state = geminiApprovalOf(raw());
    expect(state).toMatchObject({ authority: "cutex", authorityChosen: false, nativeModes: MODES, skipPermissionsPending: null });
    expect(geminiAuthorityShown("antigravity", ON, state)).toBe(true);
    expect(geminiAuthorityShown("antigravity", new Set(), state)).toBe(false);
    expect(geminiAuthorityShown("kimi", ON, state)).toBe(false);
    // Kimi / DSH / an agy without native support: cutex reports nativeSupported false, nothing shows.
    expect(geminiAuthorityShown("antigravity", ON, geminiApprovalOf(raw({ nativeSupported: false, authorityChosen: true })))).toBe(false);
    expect(geminiAuthorityPromptDue(geminiApprovalOf(raw({ nativeSupported: false })), true)).toBe(false);
    expect(geminiApprovalOf({ acpApproval: { authority: "agy" } })).toBeNull();
    expect(geminiApprovalOf({})).toBeNull();
  });
  it("the prompt is due after the owner's first message until a choice is recorded", () => {
    expect(geminiAuthorityPromptDue(geminiApprovalOf(raw()), false)).toBe(false);
    expect(geminiAuthorityPromptDue(geminiApprovalOf(raw()), true)).toBe(true);
    expect(geminiAuthorityPromptDue(geminiApprovalOf(raw({ authorityChosen: true })), true)).toBe(false);
  });
  it("the chip names the mode the running agy applied; saved null = agy's default", () => {
    expect(nativeChipText(geminiApprovalOf(native())!)).toBe("agy · auto");
    expect(nativeChipText(geminiApprovalOf(native({ nativeMode: "plan" }))!)).toBe("agy · auto"); // plan waits for the turn
    expect(nativeChipText(geminiApprovalOf(native({ nativeMode: null, effectiveAuthority: null, effectiveNativeMode: null }))!)).toBe("agy · default"); // offline: saved
    expect(nativeModeKey("accept-edits")).toBe("antigravity.authority.mode.accept-edits");
    expect(nativeModeKey("yolo-x")).toBeNull();
  });
  it("「由 agy 放行」 only for a tool that carries approvedBy agy (none today)", () => {
    expect(approvedByAgy({ id: "c", type: "commandExecution", approvedBy: "agy" } as never)).toBe(true);
    expect(approvedByAgy({ id: "c", type: "commandExecution" } as never)).toBe(false);
  });
  it("saved vs effective: after this turn, at the next start, or in effect; offline compares nothing", () => {
    expect(geminiChoiceWaiting(geminiApprovalOf(native())!)).toBeNull();
    expect(geminiChoiceWaiting(geminiApprovalOf(native({ nativeMode: "plan" }))!)).toBe("turn");
    expect(geminiChoiceWaiting(geminiApprovalOf(native({ authority: "cutex" }))!)).toBe("turn");
    expect(geminiChoiceWaiting(geminiApprovalOf(native({ nativeMode: null, effectiveNativeMode: "default" }))!)).toBeNull();
    expect(geminiChoiceWaiting(geminiApprovalOf(native({ pending: true }))!)).toBe("start");
    expect(geminiChoiceWaiting(geminiApprovalOf(native({ effectiveAuthority: null, effectiveNativeMode: null, nativeMode: "plan" }))!)).toBeNull();
  });
  it("跳过审批: the running flag vs its target; back to Cutex while agy still skips says so", () => {
    expect(geminiSkipWaiting(geminiApprovalOf(native({ skipPermissionsPending: true }))!)).toBe("on");
    expect(geminiSkipWaiting(geminiApprovalOf(raw({ authority: "cutex", skipPermissions: true, skipPermissionsPending: false }))!)).toBe("off");
    expect(geminiSkipWaiting(geminiApprovalOf(native({ skipPermissions: true }))!)).toBeNull();
  });
  it("every known mode and string has zh-CN and en words", () => {
    for (const key of Object.keys(zhCN).filter((k) => k.startsWith("antigravity.authority."))) expect(en[key as keyof typeof en], key).toBeTruthy();
    for (const mode of ["default", "accept-edits", "auto", "plan"]) expect(zhCN[`antigravity.authority.mode.${mode}` as keyof typeof zhCN]).toBeTruthy();
  });
});

describe("owner-only update", () => {
  it("is an allowed session action; main accepts only the known keys", () => {
    expect(SESSION_ACTION_METHODS).toContain(GEMINI_AUTHORITY_METHOD);
    expect(() => checkGeminiAuthorityParams(geminiAuthorityParams({ authority: "native" }))).not.toThrow();
    expect(() => checkGeminiAuthorityParams(geminiAuthorityParams({ nativeMode: "auto", skipPermissions: true }))).not.toThrow();
    expect(() => checkGeminiAuthorityParams({ authority: "agy", authorityChosen: true })).toThrow();
    expect(() => checkGeminiAuthorityParams({ authorityChosen: true })).toThrow(/nothing/);
    expect(() => checkGeminiAuthorityParams({ authority: "cutex", sandboxMode: "danger-full-access" })).toThrow(/not allowed/);
    expect(() => checkGeminiAuthorityParams({ authority: "cutex", authorityChosen: false })).toThrow();
  });
});

describe("panel and prompt", () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; sessionAction.mockClear(); notify.mockClear(); patchSessionResource.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const q = (sel: string) => host.querySelector<HTMLElement>(sel);

  it("Cutex 接管: two choices and the (?) explanation; picking agy 原生 saves it at once (no second confirmation)", async () => {
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(raw())! })));
    expect(q("[data-gemini-authority]")!.dataset.geminiAuthority).toBe("cutex");
    expect(q("[data-gemini-native]")).toBeNull();
    expect(host.textContent).toContain("antigravity.authority.help");
    await act(async () => q("[data-gemini-authority-option=native]")!.click());
    expect(sessionAction).toHaveBeenCalledWith("g", GEMINI_AUTHORITY_METHOD, { authority: "native", authorityChosen: true }, "local");
  });

  it("agy 原生: the backend's modes (unknown ids as named), a mode pick, and 跳过审批 pending until restart", async () => {
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(native())! })));
    // Known ids in the app's words; an unknown id by agy's published name.
    expect([...host.querySelectorAll<HTMLElement>("[data-gemini-native-mode]")].map((b) => b.textContent)).toEqual(["antigravity.authority.mode.default", "antigravity.authority.mode.accept-edits", "antigravity.authority.mode.auto", "antigravity.authority.mode.plan", "Yolo X"]);
    expect(q("[data-gemini-waiting]")).toBeNull();
    expect(q("[data-gemini-native-mode=auto]")!.getAttribute("aria-checked")).toBe("true");
    await act(async () => q("[data-gemini-native-mode=plan]")!.click());
    expect(sessionAction).toHaveBeenLastCalledWith("g", GEMINI_AUTHORITY_METHOD, { nativeMode: "plan", authorityChosen: true }, "local");
    await act(async () => (q("[data-gemini-skip] [role=switch]") as HTMLButtonElement).click());
    expect(sessionAction).toHaveBeenLastCalledWith("g", GEMINI_AUTHORITY_METHOD, { skipPermissions: true, authorityChosen: true }, "local");
    expect(q("[data-gemini-skip-pending]")).toBeNull();
    // Busy agy: plan saved, auto still running; 跳过审批 turned on, waiting for the restart.
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(native({ nativeMode: "plan", skipPermissionsPending: true }))! })));
    expect(q("[data-gemini-native-mode=plan]")!.getAttribute("aria-checked")).toBe("true");
    expect(q("[data-gemini-waiting]")?.dataset.geminiWaiting).toBe("turn");
    expect(q("[data-gemini-waiting]")?.textContent).toBe("antigravity.authority.waitTurn");
    expect(q("[data-gemini-skip-pending]")?.textContent).toBe("antigravity.authority.skipOn");
    expect(q("[data-gemini-skip] [role=switch]")!.getAttribute("aria-checked")).toBe("true");
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(native({ pending: true }))! })));
    expect(q("[data-gemini-waiting]")?.textContent).toBe("antigravity.authority.waitStart");
  });

  it("back to Cutex while agy still runs with the skip flag: the note shows outside the native section", () => {
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(raw({ authority: "cutex", authorityChosen: true, skipPermissions: true, skipPermissionsPending: false }))! })));
    expect(q("[data-gemini-native]")).toBeNull();
    expect(q("[data-gemini-skip-pending]")?.dataset.geminiSkipPending).toBe("off");
    expect(q("[data-gemini-skip-pending]")?.textContent).toBe("antigravity.authority.skipOff");
  });

  it("the update result replaces the session's acpApproval at once; a result without one leaves it", async () => {
    const next = native({ nativeMode: "plan" }).acpApproval;
    sessionAction.mockResolvedValueOnce({ acpApproval: next });
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(native())! })));
    await act(async () => q("[data-gemini-native-mode=plan]")!.click());
    expect(patchSessionResource).toHaveBeenCalledWith("g", "local", { acpApproval: next });
    patchSessionResource.mockClear();
    await act(async () => q("[data-gemini-native-mode=default]")!.click());
    expect(patchSessionResource).not.toHaveBeenCalled();
  });

  it("no modes yet is said; a refused save says why", async () => {
    sessionAction.mockRejectedValueOnce(new Error("owner_required: only the owner may change this") as never);
    act(() => root.render(h(GeminiAuthorityPanel, { hostId: "local", sessionId: "g", state: geminiApprovalOf(raw({ authority: "native", nativeModes: [] }))! })));
    expect(q("[data-gemini-no-modes]")).not.toBeNull();
    await act(async () => q("[data-gemini-authority-option=cutex]")!.click());
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("owner_required"), "error");
  });

  it("the prompt: keep, switch, open the panel, or close (= Cutex 接管) — each choice is recorded", async () => {
    const open = vi.fn();
    act(() => root.render(h(GeminiAuthorityPrompt, { hostId: "local", sessionId: "g", onOpenPanel: open })));
    await act(async () => q("[data-gemini-prompt=open]")!.click());
    expect(open).toHaveBeenCalledOnce();
    expect(sessionAction).not.toHaveBeenCalled();
    await act(async () => q("[data-gemini-prompt=dismiss]")!.click());
    expect(sessionAction).toHaveBeenLastCalledWith("g", GEMINI_AUTHORITY_METHOD, { authority: "cutex", authorityChosen: true }, "local");
    await act(async () => q("[data-gemini-prompt=native]")!.click());
    expect(sessionAction).toHaveBeenLastCalledWith("g", GEMINI_AUTHORITY_METHOD, { authority: "native", authorityChosen: true }, "local");
  });
});
