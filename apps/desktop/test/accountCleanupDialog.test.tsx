// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CutexClient } from "@cutex-desktop/cutex-client";
import { accountCleanup } from "../src/main/accountCleanup";
import type { CleanupPlan, CleanupRequest } from "../src/shared/accountCleanup";
import { AccountCleanupDialog } from "../src/renderer/src/components/settings/AccountCleanupDialog";

const f = vi.hoisted(() => ({ call: vi.fn(), apiFor: vi.fn(), select: vi.fn(), closeShelf: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: f.apiFor }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerDocument: () => document }));
vi.mock("../src/renderer/src/lib/stopIdle", () => ({ hostLabel: () => "Test host" }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/lib/settingsShelf", () => ({ closeSettingsShelf: f.closeShelf }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetSelect: () => f.select, useTargetSidebar: () => ({ active: [{ cutexSessionId: "a", displayName: "Ada" }, { cutexSessionId: "b", displayName: "Ben" }], projects: { projects: [{ project_id: "proj", presentation: { display_name: "Design" } }] } }) }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { en } = await import("../src/renderer/src/lib/accountCleanupMessages");
  return { useI18n: () => ({ t: (k: keyof typeof en, args?: Record<string, string>) => (en[k] ?? k) + " " + Object.values(args ?? {}).join(" ") }) };
});
const target = { hostId: "selected-host", profileId: "stable-id", name: "Account", profiles: [], onRemoved: vi.fn() };
const member = { name: "Ada", sessionId: "a", state: "running", visible: true, actions: ["interruptTurn", "takeOffline", "archive"], activeSideChats: [], blocker: null };
const plan: CleanupPlan = {
  profileId: target.profileId, profileName: target.name, members: [member, { ...member, name: "Ben", sessionId: "b", actions: ["interruptTurn", "takeOffline"] }],
  projectGrants: [{ projectId: "proj", accessAfterRemoval: "unrestricted", removesDefault: false, removesExplicitAccess: true, unrestrictedAfterRemoval: true }],
  assistantGrants: [{ assistantId: "assist", name: "Pip" }], resetCreditSchedule: {},
  settings: { clearDefaultProfile: true, clearLastQuickRunProfile: false, clearQuickChatDefault: false, clearQuickRunDirectories: [], clearsActiveAccount: false, activeAccountFallbackId: null, removeNewSessionDefaults: false },
  delegations: [{ askId: "d", title: "Contracts", requesterSessionId: "q", targetSessionId: "a", execution: "running", action: "settleTargetOnArchive" }],
};
const preview = { kind: "preview", ready: true, plan, confirmation: "DELETE ACCOUNT", planToken: "a".repeat(64) };
let root: Root;
const mount = () => act(async () => { root.render(createElement(AccountCleanupDialog, { target, onClose: vi.fn() })); });
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const button = () => q("[data-cleanup-confirm]");
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  f.apiFor.mockReturnValue({ accountCleanup: f.call });
  root = createRoot(document.createElement("div"));
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
it("reviews by host and stable ID, separates retained members, warns about unrestricted access and keeps receipt codes", async () => {
  f.call.mockImplementation(async (r: CleanupRequest) => r.action === "preview" ? preview : {
    kind: "receipt", requestId: r.requestId, status: "failed", currentStep: { kind: "projectAccess", projectId: "proj" },
    steps: [{ sessionId: "a", action: "interruptTurn", outcome: "alreadyFinished" }, { sessionId: "a", action: "archive" }],
    error: { code: "new_host_error", message: "Not available" },
  });
  await mount();
  expect(f.apiFor).toHaveBeenCalledWith(target.hostId);
  expect(f.call).toHaveBeenCalledExactlyOnceWith({ action: "preview", profileId: "stable-id" });
  expect(q("[data-unrestricted]")?.textContent).toContain("Design");
  const sections = [...document.querySelectorAll("section")].map((s) => s.textContent);
  expect(sections[0]).toContain("Ada");
  expect(sections[0]).not.toContain("Ben");
  expect(sections[1]).toContain("Ben");
  expect(document.body.textContent).toContain("Contracts");
  expect(document.body.textContent).toContain("Pip");
  await act(async () => { button()!.click(); });
  expect(q('[data-account-cleanup="failed"]')?.textContent).toContain("new_host_error");
  expect(document.body.textContent).toContain("Turn finished before interruption");
  expect(document.body.textContent).toContain("Design");
  expect(target.onRemoved).not.toHaveBeenCalled();
  await act(async () => { q("[data-cleanup-retry]")!.click(); });
  expect(f.call.mock.calls.map(([r]) => r.action)).toEqual(["preview", "execute", "preview"]);
});
it("identifies the next pending member action after a partial stop", async () => {
  f.call.mockImplementation(async (r: CleanupRequest) => r.action === "preview" ? preview : {
    kind: "receipt", requestId: r.requestId, status: "failed", currentStep: { kind: "member", sessionId: "a" },
    steps: [{ sessionId: "a", action: "interruptTurn" }], error: { code: "runtime_stop_pending" },
  });
  await mount();
  await act(async () => { button()!.click(); });
  const status = q('[role="status"]')?.textContent;
  expect(status).toContain("Ada");
  expect(status).toContain("Take member offline");
  expect(status).not.toContain("Archive member");
});
it.each(["runtime_starting", "runtime_idle_unconfirmed", "side_chat_active", "archive_requires_explicit_director_rotation",
  "personal_assistant_lifecycle_managed", "future_blocker"])("explains %s and cannot execute until a successful refresh", async (blocker) => {
  f.call.mockResolvedValue({ ...preview, ready: false, plan: { ...plan, members: [{ ...member, activeSideChats: ["chat-123"], actions: [], blocker }] } });
  await mount();
  expect(button()).toBeNull();
  expect(q("[data-cleanup-retry]")).toBeTruthy();
  expect(document.body.textContent).toContain("chat-123");
  if (blocker === "future_blocker") expect(document.body.textContent).toContain(blocker);
  expect(f.call).toHaveBeenCalledTimes(1);
});

it("separates the new-agent default from active selection and translates known member states and actions", async () => {
  f.call.mockResolvedValue({ ...preview, plan: { ...plan, members: [
    { ...member, state: "idle", actions: ["holdDelegationDelivery"] },
    { ...member, state: "future_state", actions: ["future_action"] },
  ], settings: { ...plan.settings, clearsActiveAccount: true, activeAccountFallbackId: "other" } } });
  await mount();
  const warning = q("[data-cleanup-default]")?.closest('[role="alert"]');
  expect(warning?.textContent).toContain("no default account");
  expect(warning?.textContent).toContain("Switch the active account to");
  expect(warning?.textContent).toContain("other");
  expect(document.body.textContent).toContain("Idle");
  expect(document.body.textContent).toContain("Pause delegation delivery");
  expect(document.body.textContent).toContain("future_state");
  expect(document.body.textContent).toContain("future_action");
});
it("keeps failed pause releases visible outside the collapsed history and opens only listed conversations", async () => {
  f.call.mockImplementation(async (r: CleanupRequest) => r.action === "preview" ? preview : {
    kind: "receipt", requestId: r.requestId, status: "failed",
    error: { code: "pause_error" }, steps: [{ action: "deleteAccount" },
      { action: "releaseTemporaryPauses", sessionId: "b", errorCode: "pause_error" },
      { action: "releaseTemporaryPauses", sessionId: "unlisted", errorCode: "other_error" },
      ...Array(6).fill({ action: "releaseTemporaryPauses", sessionId: "c" })],
  });
  await mount();
  await act(async () => { button()!.click(); });
  expect(q("h2")?.textContent).toContain("Account deleted with unfinished steps");
  const warning = q("[data-open-paused]")?.closest('[role="alert"]');
  for (const value of ["Ben", "Resume sending", "pause_error", "unlisted", "other_error"]) expect(warning?.textContent).toContain(value);
  expect(document.querySelectorAll("[data-open-paused]")).toHaveLength(1);
  await act(async () => { q("[data-open-paused]")!.click(); });
  expect(f.select).toHaveBeenCalledWith("b");
  expect(f.closeShelf).toHaveBeenCalledOnce();
  expect(target.onRemoved).toHaveBeenCalledOnce();
});

it.each(["interrupted", "failed", "cancelled"])("names unresolved holds after %s and links each retained member", async (status) => {
  f.call.mockImplementation(async (r: CleanupRequest) => r.action === "preview" ? preview : {
    kind: "receipt", requestId: r.requestId, status, steps: [
      { sessionId: "archived", action: "holdDelegationDelivery" },
      { sessionId: "archived", action: "archive" },
      { sessionId: "resumed", action: "holdDelegationDelivery" },
      { sessionId: "resumed", action: "releaseTemporaryPauses", inputQueueResumed: true },
      { sessionId: "a", action: "holdDelegationDelivery" },
      { sessionId: "b", action: "holdDelegationDelivery" },
      { sessionId: "b", action: "releaseTemporaryPauses", errorCode: "new_release_error", delegationDeliveryResumed: false, inputQueueResumed: false },
    ],
  });
  await mount();
  await act(async () => { button()!.click(); });
  const warning = q('[data-open-paused="a"]')?.closest('[role="alert"]');
  for (const value of ["Ada", "Ben", "still paused", "Resume sending", "new_release_error"]) expect(warning?.textContent).toContain(value);
  for (const value of ["archived", "resumed"]) expect(warning?.textContent).not.toContain(value);
  expect(document.body.textContent).not.toContain("Existing pause kept");
  expect([...document.querySelectorAll("[data-open-paused]")].map((b) => b.getAttribute("data-open-paused"))).toEqual(["a", "b"]);
  await act(async () => { q('[data-open-paused="a"]')!.click(); });
  expect(f.select).toHaveBeenCalledWith("a");
  expect(target.onRemoved).not.toHaveBeenCalled();
});
it("marks only an explicit double-false release without errors as a preserved pause", async () => {
  f.call.mockImplementation(async (r: CleanupRequest) => r.action === "preview" ? preview : {
    kind: "receipt", requestId: r.requestId, status: "failed", steps: [
      { sessionId: "a", action: "holdDelegationDelivery" },
      { sessionId: "a", action: "releaseTemporaryPauses", delegationDeliveryResumed: false, inputQueueResumed: false, errorCode: null },
      { sessionId: "b", action: "releaseTemporaryPauses", delegationDeliveryResumed: false, inputQueueResumed: true },
      { sessionId: "unknown", action: "releaseTemporaryPauses" },
    ],
  });
  await mount();
  await act(async () => { button()!.click(); });
  expect(q("[data-open-paused]")).toBeNull();
  expect(document.body.textContent?.match(/Existing pause kept/g)).toHaveLength(1);
  expect(document.body.textContent).toContain("Input queue resumed");
});
it("uses afterDelete on a failed HTTP 409 receipt with deletion followed by a failed release", async () => {
  f.call.mockImplementation(async (r: CleanupRequest) => {
    if (r.action === "preview") return preview;
    const client = { url: () => "http://mock-only", headers: () => ({}), fetchRaw: async () => Response.json({
      requestId: r.requestId, profileId: target.profileId, status: "failed", currentStep: null, error: { code: "release_error" },
      steps: [{ sessionId: "b", action: "holdDelegationDelivery" }, { action: "deleteAccount" },
        { sessionId: "b", action: "releaseTemporaryPauses", delegationDeliveryResumed: false, inputQueueResumed: false, errorCode: "release_error" }],
    }, { status: 409 }) } as unknown as CutexClient;
    return accountCleanup(client, r);
  });
  await mount();
  await act(async () => { button()!.click(); });
  expect(q('[data-account-cleanup="failed"] [role="status"]')?.textContent).toContain("The account is already deleted.");
  expect(q("[data-cleanup-retry]")).toBeNull();
  expect(q("[data-open-paused]")?.getAttribute("data-open-paused")).toBe("b");
  expect(document.body.textContent).not.toContain("Existing pause kept");
});
