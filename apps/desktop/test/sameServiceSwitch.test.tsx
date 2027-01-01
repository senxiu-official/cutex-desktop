// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SAME_SERVICE_FEATURE } from "../src/shared/sameService";
import { switchStartKey } from "../src/renderer/src/lib/sameServiceRefusal";
import type { ProfileItem } from "../src/shared/ipc";

const api = vi.hoisted(() => ({
  listProfiles: vi.fn(), switchProfile: vi.fn(), sameServiceTargets: vi.fn(), previewSameServiceSwitch: vi.fn(),
  submitSameServiceSwitch: vi.fn(), sameServiceReceipt: vi.fn(), profileSwitchGroups: vi.fn(), changeProfileSwitchGroup: vi.fn(),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: String }));
vi.mock("../src/renderer/src/i18n", async original => ({ ...await original<object>(), useI18n: () => ({
  t: (key: string, vars?: { code?: string; name?: string; members?: string }) => key === "unknownCode.with" ? `${key} ${vars?.code}`
    : key === "sameService.latest" ? `${key} ${vars?.name}: ${vars?.members}` : key, locale: "en",
}) }));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/modelDisplay", async original => ({ ...await original<object>(), useModelName: () => () => "" }));
const { useApp } = await import("../src/renderer/src/store");
const { ProfileSwitch } = await import("../src/renderer/src/components/ProfileSwitch");
const { ConversationScope } = await import("../src/renderer/src/lib/conversationScope");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
const { SwitchGroupsButton } = await import("../src/renderer/src/components/settings/SwitchGroupsButton");
const { warmSameServiceTargets } = await import("../src/renderer/src/lib/sameServiceSwitch");

it("shares a pending quota warm-up with opening, then revalidates on reopen", async () => {
  let finish!: () => void;
  api.sameServiceTargets.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(success(candidates)); }));
  warmSameServiceTargets("local", "member", "id-A", 71);
  await render();
  expect(api.sameServiceTargets).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(select()).not.toBeNull();
  act(() => root.render(null));
  await render();
  expect(api.sameServiceTargets).toHaveBeenCalledTimes(2);
});

it("evicts old shapes and never shares a warm-up across revisions or host resets", async () => {
  for (let i = 0; i < 129; i++) warmSameServiceTargets("local", String(i), "id-A", 71);
  await act(async () => {});
  warmSameServiceTargets("local", "128", "id-A", 71);
  expect(api.sameServiceTargets).toHaveBeenCalledTimes(129);
  warmSameServiceTargets("local", "0", "id-A", 71);
  expect(api.sameServiceTargets).toHaveBeenCalledTimes(130);
  warmSameServiceTargets("local", "member", "id-A", 70);
  warmSameServiceTargets("local", "member", "id-A", 71);
  fireHostReset("local");
  warmSameServiceTargets("local", "member", "id-A", 71);
  expect(api.sameServiceTargets).toHaveBeenCalledTimes(133);
});

const original = useApp.getState();
const profiles = ["A", "B", "C", "D"].map(name => ({ name, id: `id-${name}`, cliKind: "codex", providerFamily: name === "C" ? "custom" : "api", allowSessionSwitch: true })) as ProfileItem[];
const candidates = {
  sessionRevision: 72, sourceProfileId: "id-A", groupRevision: 5,
  targets: [{ profileId: "id-B", eligible: false, reason: { code: "profile_switch_disallowed", message: "" } }, { profileId: "id-C", eligible: true, reason: null }],
};
const preview = {
  previewId: "p1", sourceProfileId: "id-A", targetProfileId: "id-C", targetEndpoint: "https://example.com", targetModel: "gpt-example",
  when: "afterTurn", boundary: { throughTurnId: "turn1", waitingForTurnId: "turn2" }, context: { coverage: "truncated", estimatedTokens: 50, cache: "cold" },
};
const receipt = { cutexSessionId: "member", sourceProfileId: "id-A", targetProfileId: "id-C", effectiveProfileId: "id-A", status: "scheduled" };
const success = (value: unknown) => ({ ok: true, value });
const fail = (code: string) => ({ ok: false, code, message: "" });
const features = new Set(["profile-switch-family", SAME_SERVICE_FEATURE]);
const sidebar = { active: [{ cutexSessionId: "member", profile: "A", revision: 71 }], retired: [], hostRows: {} };
let root: ReturnType<typeof createRoot>;
let element: HTMLDivElement;
const find = (query: string) => document.querySelector<HTMLButtonElement>(query)!;
const click = async (item: HTMLElement) => act(async () => item.click());
const textButton = (key: string) => [...document.querySelectorAll("button")].find(node => node.textContent === key)!;
const option = (name: string) => find(`[role=option][data-value="${name}"]`);
const select = () => find("[data-testid=profile-switch-select]");
const render = async (hostId = "local") => act(async () => {
  root.render(<ConversationScope.Provider value={{ hostId, paneId: "main", sessionId: "member", focused: true, visible: true }}>
    <ProfileSwitch profile="A" sessionId="member" busy />
  </ConversationScope.Provider>);
});

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.resetAllMocks();
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  useApp.setState({ hosts: { active: "local", hosts: [{ id: "local" }, { id: "other" }] } as never, sidebar: sidebar as never, features,
    byHost: { other: { sidebar, features } } as never, refreshHostSidebar: vi.fn(async () => {}) });
  api.listProfiles.mockResolvedValue({ profiles, defaultProfile: "A" });
  api.sameServiceTargets.mockResolvedValue(success(candidates));
  api.previewSameServiceSwitch.mockResolvedValue(success({ ...preview, expiresAt: new Date(Date.now() + 60_000).toISOString() }));
  api.switchProfile.mockResolvedValue({ status: "scheduled" });
  api.submitSameServiceSwitch.mockImplementation(async (_session, actionId) => success({ ...receipt, actionId }));
});

afterEach(() => {
  act(() => root.unmount());
  element.remove();
  fireHostReset("local");
  fireHostReset("other");
  useApp.setState(original, true);
  vi.useRealTimers();
});

it("routes group members first even in the same family, and asks before transferring history", async () => {
  await render();
  await click(select());
  expect(document.querySelectorAll('[role=option][data-value="B"]')).toHaveLength(1);
  expect(option("B").disabled).toBe(true);
  expect(option("B").parentElement?.dataset.tip).toContain("profile_switch_disallowed");
  await click(option("C"));
  expect(api.switchProfile).not.toHaveBeenCalled();
  expect(api.previewSameServiceSwitch).toHaveBeenCalledWith("member", "id-C", 72);
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
  expect(element.textContent).toContain("sameService.limits");
  expect(element.textContent).not.toContain("sameService.offline");
  for (const word of ["https://example.com", "gpt-example", "sameService.coverage.truncated", "sameService.wait", "sameService.cache"]) expect(element.textContent).toContain(word);
  await click(textButton("dialog.cancel"));
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
  await click(select());
  await click(option("D"));
  expect(api.switchProfile).toHaveBeenCalledWith("member", "D", "afterTurn", 71);
});

it("explains saved offline selection and revalidation before the owner confirms", async () => {
  useApp.setState({ sidebar: { ...sidebar, active: [{ ...sidebar.active[0], runtime: { status: "offline" } }] } as never });
  api.previewSameServiceSwitch.mockResolvedValue(success({ ...preview, when: "now", expiresAt: new Date(Date.now() + 60_000).toISOString() }));
  await render();
  await click(select());
  await click(option("C"));
  expect(element.textContent).toContain("sameService.offline");
  expect(element.textContent).toContain("sameService.limits");
  expect(element.textContent).not.toContain("sameService.now");
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
});

it("reports history restrictions from message actions without hiding unrelated errors", async () => {
  const { structuralErrorText } = await import("../src/renderer/src/lib/structuralGateView");
  const { translate } = await import("../src/renderer/src/i18n");
  expect(structuralErrorText(new Error("same_service_history_replay_unsupported: cannot replay")))
    .toEqual({ text: translate("sameService.historyBlocked"), refused: true });
  expect(structuralErrorText(new Error("profile_switch_busy: pending")))
    .toEqual({ text: translate("sameService.historyBusy"), refused: true });
  expect(structuralErrorText(new Error("other_error: same_service_history_replay_unsupported")))
    .toEqual({ text: "other_error: same_service_history_replay_unsupported", refused: false });
});

it("distinguishes first-start checks from other runtime failures", () => {
  expect(switchStartKey(new Error("runtime_mutation_failed: launch: the confirmed same-service target route changed before launch"))).toBe("sameService.routeChanged");
  expect(switchStartKey({ message: "the account group changed before same-service launch" })).toBe("sameService.groupChanged");
  expect(switchStartKey({ message: "the reviewed Native launch differs from the saved same-service context boundary" })).toBe("sameService.modelChanged");
  expect(switchStartKey({ message: "the target account is outside the project's account scope" })).toBe("sameService.scopeChanged");
  expect(switchStartKey(new Error("other_error: the confirmed same-service target route changed before launch"))).toBeNull();
  expect(switchStartKey(new Error("runtime_start_failed: unknown failure"))).toBeNull();
});

it("keeps the old switcher on a host without the capability", async () => {
  useApp.setState({ features: new Set(["profile-switch-family"]) });
  await render();
  await click(select());
  expect(api.sameServiceTargets).not.toHaveBeenCalled();
  expect(option("C")).toBeNull();
  await click(option("B"));
  expect(api.switchProfile).toHaveBeenCalledOnce();
});

it("requires a preview even for an eligible same-family member and will not submit it after expiry", async () => {
  vi.useFakeTimers();
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, targets: [{ profileId: "id-B", eligible: true, reason: null }] }));
  api.previewSameServiceSwitch.mockResolvedValue(success({ ...preview, targetProfileId: "id-B", expiresAt: new Date(Date.now() + 5000).toISOString(),
    when: "now", boundary: { throughTurnId: null, waitingForTurnId: null } }));
  await render();
  await click(select());
  await click(option("B"));
  expect(api.switchProfile).not.toHaveBeenCalled();
  expect(element.textContent).toContain("sameService.now");
  expect(element.textContent).toContain("sameService.noHistory");
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(element.textContent).toContain("profile_switch_preview_stale");
  expect(find("[data-switch-review]")).toBeNull();
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
});

it("does not reuse a preview after the host drops the capability", async () => {
  await render();
  await click(select());
  await click(option("C"));
  expect(find("[data-switch-review]")).toBeTruthy();
  await act(async () => useApp.setState({ features: new Set(["profile-switch-family"]) }));
  expect(find("[data-switch-review]")).toBeNull();
  await act(async () => useApp.setState({ features }));
  expect(find("[data-switch-review]")).toBeNull();
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
});

it("does not fall back to an ordinary switch while the host cannot classify targets", async () => {
  api.sameServiceTargets.mockResolvedValue(fail("future_switch_code"));
  await render();
  expect(select().disabled).toBe(true);
  expect(element.textContent).toContain("future_switch_code");
  expect(api.switchProfile).not.toHaveBeenCalled();
});

it("ignores previews returned after changing hosts", async () => {
  let resolve!: (value: unknown) => void;
  api.previewSameServiceSwitch.mockReturnValue(new Promise(done => { resolve = done; }));
  await render();
  await click(select());
  await click(option("C"));
  await render("other");
  await act(async () => resolve(success(preview)));
  expect(find("[data-switch-review]")).toBeNull();
  expect(api.submitSameServiceSwitch).not.toHaveBeenCalled();
});

it("keeps the source while scheduled and follows the same action through running and switched", async () => {
  vi.useFakeTimers();
  api.sameServiceReceipt.mockResolvedValueOnce(success({ ...receipt, status: "running" })).mockResolvedValueOnce(success({ ...receipt, status: "switched", effectiveProfileId: "id-C" }));
  await render();
  await click(select());
  await click(option("C"));
  await click(textButton("sameService.confirm"));
  expect(api.submitSameServiceSwitch).toHaveBeenCalledWith("member", expect.any(String), "p1");
  expect(select().dataset.value).toBe("A");
  expect(element.textContent).toContain("sameService.scheduled");
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(element.textContent).toContain("sameService.running");
  await act(async () => vi.advanceTimersByTimeAsync(1200));
  expect(element.textContent).toContain("sameService.switched");
  expect(api.sameServiceReceipt).toHaveBeenLastCalledWith("member", api.submitSameServiceSwitch.mock.calls[0]![1]);
  expect(useApp.getState().refreshHostSidebar).toHaveBeenCalledWith("local");
});

it("looks up an uncertain submit without sending another one and checks a failure again before preview", async () => {
  api.submitSameServiceSwitch.mockRejectedValue(new Error("offline"));
  api.sameServiceReceipt.mockResolvedValueOnce(fail("unreachable")).mockResolvedValue(success({
    ...receipt, status: "failed", failure: { code: "profile_switch_failed", recovery: "sourceRestored" },
  }));
  await render();
  await click(select());
  await click(option("C"));
  await click(textButton("sameService.confirm"));
  expect(select().disabled).toBe(true);
  await click(textButton("sameService.receipt"));
  expect(element.textContent).toContain("sameService.sourceRestored");
  await click(select());
  await click(option("C"));
  expect(api.sameServiceReceipt).toHaveBeenCalledTimes(3);
  expect(api.submitSameServiceSwitch).toHaveBeenCalledOnce();
  expect(api.previewSameServiceSwitch).toHaveBeenCalledTimes(2);
});

it("recovers an active action on reopen", async () => {
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "pending" }));
  api.sameServiceReceipt.mockResolvedValue(success({ ...receipt, actionId: "pending" }));
  await render();
  expect(api.sameServiceReceipt).toHaveBeenCalledWith("member", "pending");
  expect(select().disabled).toBe(true);
  expect(element.textContent).toContain("sameService.scheduled");
});

it.each([["sourceRetained", "sameService.sourceRetained"], ["unconfirmed", "sameService.unconfirmed"]])("reports %s without claiming a switch", async (recovery, message) => {
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "resumed" }));
  api.sameServiceReceipt.mockResolvedValue(success({ ...receipt, status: "failed", failure: { code: "profile_switch_failed", recovery } }));
  await render();
  expect(element.textContent).toContain(message);
  expect(element.textContent).not.toContain("sameService.switched");
});

it("review: still reports unconfirmed recovery when the next candidate read cannot verify the source", async () => {
  api.submitSameServiceSwitch.mockImplementation(async (_session, actionId) => success({
    ...receipt, actionId, status: "failed", effectiveProfileId: null, throughTurnId: null, nativeThreadId: "native",
    failure: { code: "profile_switch_recovery_unconfirmed", message: "", recovery: "unconfirmed" },
  }));
  await render();
  await click(select());
  await click(option("C"));
  await click(textButton("sameService.confirm"));
  // Its own words say to take the agent offline; the generic 「尚未确认当前账号」 is not repeated.
  expect(element.textContent).toContain("sameService.error.profile_switch_recovery_unconfirmed");
  expect(element.textContent).not.toContain("sameService.unconfirmed");
  await act(async () => root.render(null));
  api.sameServiceTargets.mockResolvedValue(success({
    sessionRevision: 73, groupRevision: 5, sourceProfileId: null, targets: [],
    reason: { code: "profile_switch_source_unverified", message: "" },
  }));
  await render();
  expect(element.textContent).toContain("profile_switch_source_unverified");
  expect(element.textContent).toContain("sameService.error.profile_switch_recovery_unconfirmed");
});

const group = { id: "one", name: "GPT", profileIds: ["id-A"] };
const newer = { ...group, name: "GPT new", profileIds: ["id-A", "id-D"] };

async function editGroup() {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.open = true; },
    close(this: HTMLDialogElement) { this.open = false; },
  });
  api.profileSwitchGroups.mockResolvedValueOnce(success({ revision: 2, groups: [group] }))
    .mockResolvedValue(success({ revision: 3, groups: [newer] }));
  await act(async () => root.render(<SwitchGroupsButton hostId="local" profiles={profiles} refresh={vi.fn()} />));
  await click(find("[data-switch-groups]"));
  await click(textButton("sameService.edit"));
  await click(find('[role=checkbox][aria-label="C"]'));
}

it("review: retry after a rejected save does not silently rebase the draft over another edit", async () => {
  api.changeProfileSwitchGroup.mockResolvedValueOnce(fail("idempotency_conflict"))
    .mockResolvedValue(success({ revision: 4, groups: [group] }));
  await editGroup();
  await click(textButton("sameService.save"));
  await click(textButton("hostAction.retry"));
  expect(api.changeProfileSwitchGroup).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 2 }));
  expect(api.changeProfileSwitchGroup).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain("sameService.latest GPT new: A, D");
  expect(document.querySelector<HTMLInputElement>('[aria-label="sameService.name"]')?.value).toBe("GPT");
  expect(find('[role=checkbox][aria-label="C"]').getAttribute("aria-checked")).toBe("true");
  expect(find('[role=checkbox][aria-label="D"]').getAttribute("aria-checked")).toBe("false");
});

it("review: a retry that reads a newer group requires a fresh delete confirmation", async () => {
  api.changeProfileSwitchGroup.mockResolvedValueOnce(fail("idempotency_conflict"))
    .mockResolvedValue(success({ revision: 4, groups: [] }));
  await editGroup();
  await click(textButton("sameService.delete"));
  await click(textButton("sameService.delete"));
  await click(textButton("hostAction.retry"));
  expect(document.body.textContent).toContain("sameService.latest");
  expect(document.body.textContent).not.toContain("sameService.deleteHint");
  await click(textButton("sameService.delete"));
  expect(api.changeProfileSwitchGroup).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain("sameService.deleteHint");
  await click(textButton("sameService.delete"));
  expect(api.changeProfileSwitchGroup).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 3, operation: { kind: "delete", id: group.id },
  }));
});

it("review: retry after an unknown write reuses the original action without reloading", async () => {
  api.changeProfileSwitchGroup.mockResolvedValueOnce(fail("outcome_unknown"))
    .mockResolvedValue(success({ revision: 3, groups: [group] }));
  await editGroup();
  await click(textButton("sameService.save"));
  await click(textButton("hostAction.retry"));
  expect(api.profileSwitchGroups).toHaveBeenCalledOnce();
  expect(api.changeProfileSwitchGroup).toHaveBeenCalledTimes(2);
  expect(api.changeProfileSwitchGroup.mock.calls[1]).toEqual(api.changeProfileSwitchGroup.mock.calls[0]);
});

it("keeps a failed group read distinct from the latest confirmed membership", async () => {
  api.changeProfileSwitchGroup.mockResolvedValueOnce(fail("revision_conflict"));
  await editGroup();
  api.profileSwitchGroups.mockResolvedValueOnce(fail("unreachable"));
  await click(textButton("sameService.save"));
  expect(document.body.textContent).not.toContain("sameService.latest");
  expect(textButton("sameService.save").dataset.tip).toContain("unreachable");
  await click(textButton("sameService.save"));
  expect(api.changeProfileSwitchGroup).toHaveBeenCalledOnce();
  await click(textButton("hostAction.retry"));
  expect(document.body.textContent).toContain("sameService.latest GPT new: A, D");
  expect(find('[role=checkbox][aria-label="C"]').getAttribute("aria-checked")).toBe("true");
});

it("review: explains temporary locks during save and conflict reload", async () => {
  let finishWrite!: (value: unknown) => void;
  let finishRead!: (value: unknown) => void;
  api.changeProfileSwitchGroup.mockReturnValueOnce(new Promise(resolve => { finishWrite = resolve; }));
  await editGroup();
  api.profileSwitchGroups.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
  await click(textButton("sameService.save"));
  const member = () => find('[role=checkbox][aria-label="C"]');
  expect(member().parentElement?.dataset.tip).toBe("sameService.saving");
  expect(textButton("dialog.cancel").dataset.tip).toBe("sameService.saving");
  expect(textButton("sameService.delete").dataset.tip).toBe("sameService.saving");
  await click(textButton("dialog.cancel"));
  await act(async () => finishWrite(fail("revision_conflict")));
  expect(member().parentElement?.dataset.tip).toBe("sameService.loading");
  expect(textButton("sameService.delete").dataset.tip).toBe("sameService.loading");
  await click(textButton("sameService.delete"));
  expect(document.body.textContent).not.toContain("sameService.deleteHint");
  await act(async () => finishRead(success({ revision: 3, groups: [newer] })));
  expect(member().disabled).toBe(false);
  expect(textButton("sameService.delete").dataset.tip).toBeUndefined();
});

it("preserves the draft after a conflicting group edit and resubmits the whole membership against the new revision", async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.open = true; },
    close(this: HTMLDialogElement) { this.open = false; },
  });
  const second = { id: "two", name: "Lab", profileIds: ["id-B"] };
  const refresh = vi.fn(async () => {});
  api.profileSwitchGroups.mockResolvedValueOnce(success({ revision: 2, groups: [group, second] })).mockResolvedValue(success({ revision: 3, groups: [group, second] }));
  api.changeProfileSwitchGroup.mockResolvedValueOnce(fail("revision_conflict")).mockResolvedValue(success({ revision: 4, groups: [] }));
  await act(async () => root.render(<SwitchGroupsButton hostId="local" profiles={profiles} refresh={refresh} />));
  await click(find("[data-switch-groups]"));
  await click(textButton("sameService.edit"));
  expect(find('[role=checkbox][aria-label="B"]').disabled).toBe(true);
  await click(find('[role=checkbox][aria-label="C"]'));
  await click(textButton("sameService.save"));
  expect(refresh).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain("sameService.changed");
  expect(find('[role=checkbox][aria-label="C"]').getAttribute("aria-checked")).toBe("true");
  await click(textButton("sameService.save"));
  expect(api.changeProfileSwitchGroup).toHaveBeenLastCalledWith({
    actionId: expect.any(String), expectedRevision: 3, operation: { kind: "update", ...group, profileIds: ["id-A", "id-C"] },
  });
});

it("shows why recovery is unconfirmed behind 查看原因, an unknown cause with its code", async () => {
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "resumed" }));
  api.sameServiceReceipt.mockResolvedValue(success({ ...receipt, status: "failed", effectiveProfileId: null, failure: {
    code: "profile_switch_recovery_unconfirmed", message: "", recovery: "unconfirmed",
    cause: "profile_switch_newer_cause", detail: "could not start the source runtime: fixture_start_refused",
  } }));
  await render();
  const why = element.querySelector<HTMLDetailsElement>("[data-switch-why]")!;
  expect(why.open).toBe(false);
  expect(why.querySelector("summary")!.textContent).toBe("sameService.why");
  expect(why.textContent).toContain("sameService.cause");
  expect(why.textContent).toContain("unknownCode.with profile_switch_newer_cause");
  expect(why.textContent).toContain("could not start the source runtime: fixture_start_refused");
  expect(element.textContent).not.toContain("sameService.unconfirmed");
});

it("words a known cause and leaves the expander out of a failure without cause or detail", async () => {
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "resumed" }));
  api.sameServiceReceipt.mockResolvedValueOnce(success({ ...receipt, status: "failed", effectiveProfileId: null, failure: {
    code: "profile_switch_recovery_unconfirmed", message: "", recovery: "unconfirmed", cause: "profile_switch_preview_stale",
  } }));
  await render();
  expect(element.querySelector("[data-switch-why]")!.textContent).toContain("sameService.error.profile_switch_preview_stale");
  expect(element.querySelector("[data-switch-why]")!.textContent).not.toContain("sameService.detail");
  await act(async () => root.render(null));
  api.sameServiceReceipt.mockResolvedValue(success({ ...receipt, actionId: "other", status: "failed", failure: { code: "profile_switch_failed", message: "", recovery: "sourceRetained" } }));
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "other" }));
  await render();
  expect(element.textContent).toContain("sameService.sourceRetained");
  expect(element.querySelector("[data-switch-why]")).toBeNull();
});

it.each([["offline", "sameService.sourceRestoredOffline"], ["online", "sameService.sourceRestored"]])("a restored source on an %s agent", async (status, message) => {
  const row = { ...sidebar.active[0], runtime: { status } };
  useApp.setState({ sidebar: { ...sidebar, active: [row] } as never });
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, activeActionId: "resumed" }));
  api.sameServiceReceipt.mockResolvedValue(success({ ...receipt, status: "failed", failure: { code: "profile_switch_failed", message: "", recovery: "sourceRestored" } }));
  await render();
  const text = element.querySelector("[data-switch-result]")!.textContent!;
  expect(text).toContain(message);
  if (status === "online") expect(text).not.toContain("sameService.sourceRestoredOffline");
});

it("points an old runtime at the batch upgrade on Settings › 运行时 instead of a retry", async () => {
  const openSettings = vi.fn();
  useApp.setState({ openSettings } as never);
  api.sameServiceTargets.mockResolvedValue(success({ ...candidates, targets: [], reason: { code: "profile_switch_runtime_unsupported", message: "" } }));
  await render();
  expect(element.textContent).toContain("sameService.error.profile_switch_runtime_unsupported");
  expect(textButton("hostAction.retry")).toBeUndefined();
  await click(find("[data-switch-upgrade]"));
  expect(openSettings).toHaveBeenCalledWith("runtime", undefined);
});

it("words an unconfirmed recovery refusal on start, send, fork and revert instead of retrying it", async () => {
  const { structuralErrorText } = await import("../src/renderer/src/lib/structuralGateView");
  const { sendErrorText } = await import("../src/renderer/src/lib/legacyDelivery/outbox");
  const { isTransientError } = await import("../src/renderer/src/lib/transientError");
  const { translate } = await import("../src/renderer/src/i18n");
  const error = new Error("profile_switch_recovery_unconfirmed: Account switch recovery is not confirmed. Take the agent offline to restore its source account.");
  expect(switchStartKey(error)).toBe("sameService.error.profile_switch_recovery_unconfirmed");
  expect(switchStartKey({ code: "profile_switch_recovery_unconfirmed", message: "" })).toBe("sameService.error.profile_switch_recovery_unconfirmed");
  expect(structuralErrorText(error)).toEqual({ text: translate("sameService.error.profile_switch_recovery_unconfirmed"), refused: true });
  expect(sendErrorText(error, () => "capacity", code => `translated:${code}`)).toBe("translated:profile_switch_recovery_unconfirmed");
  expect(isTransientError(error)).toBe(false);
});
