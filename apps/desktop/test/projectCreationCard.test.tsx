// @vitest-environment jsdom
// The project creation card (r307, owner 2026-11-30): approve as proposed sends the digest alone, an edit in place
// switches to 「按修改批准」 with only the changed field, a denial carries no selection, and a refusal shows in words.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalRecord } from "../src/shared/ipc";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
const decide = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/lib/approvalDecision", () => ({ decideApprovalOn: decide }));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: ({ label, name }: { label?: string | null; name: string | null }) => h("span", { "data-who": "" }, label || name) }));
// The pickers read hosts and Profiles; the director row is not opened here.
vi.mock("../src/renderer/src/components/ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("../src/renderer/src/components/ConversationModelControls", () => ({ EffortPicker: () => null }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ folderDialog: vi.fn() }));

const { ProjectCreationCard } = await import("../src/renderer/src/components/ProjectCreationCard");

const DIGEST = "3f".repeat(32);
const record: ApprovalRecord = {
  approvalId: "apr-1", kind: "personal_assistant_project_creation", reason: "personal_assistant_project_creation", requesterCutexSessionId: "kai", requesterName: "Kai", summary: "", requestSha256: DIGEST, state: "pending", createdAt: new Date().toISOString(),
  details: { assistantId: "pa-1", actionId: "act-1", projectRef: { instanceId: "i", projectId: "ledger" }, workspacePath: "/w/ledger", createsDirectory: true,
    proposal: { presentation: { display_name: "Ledger", badge_label: "L", color: "#000", icon: null }, workspace: { kind: "new", parent: { path: "/w", identity: "p" }, directoryName: "ledger" },
      director: { name: "ledger-lead", profile: "claude", model: "claude-sonnet-5-5", reasoning: "medium", cwd: "/w/ledger", runtime_backend: "claude_subscription" }, firstTask: "Sort the bills" } },
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const button = (text: string) => [...div.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const type = (el: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(async () => {
  decide.mockReset();
  decide.mockResolvedValue({ ok: true, approval: { ...record, state: "approved" } });
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  await act(async () => root.render(h(ProjectCreationCard, { record, hostId: "local", variant: "page" })));
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the project creation card", () => {
  it("shows the proposal and approves it as proposed with the digest alone", async () => {
    expect(div.textContent).toContain("Ledger");
    expect(div.textContent).toContain("/w/ledger");
    expect(div.textContent).toContain("Sort the bills");
    await act(async () => button("paCreate.approve").click());
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide.mock.calls[0]![2]).toBe("approve");
    expect(decide.mock.calls[0]![5]).toEqual({ expectedProposalDigest: DIGEST });
  });

  it("an edit in place approves with just that field", async () => {
    const edit = div.querySelector('[data-pa-create-row="name"]')!.nextElementSibling!.querySelector("button")!;
    await act(async () => edit.click());
    const input = div.querySelector('[data-pa-create-row="name"] input') as HTMLInputElement;
    await act(async () => type(input, "Family ledger"));
    expect(div.querySelector('[data-pa-create-changed="name"]')).not.toBeNull();
    await act(async () => button("paCreate.approveEdited").click());
    expect(decide.mock.calls[0]![5]).toEqual({ expectedProposalDigest: DIGEST, projectName: "Family ledger" });
  });

  it("a denial carries no selection; a refusal shows in words", async () => {
    await act(async () => button("paCreate.deny").click());
    expect(decide.mock.calls[0]![2]).toBe("deny");
    expect(decide.mock.calls[0]![5]).toBeUndefined();
    decide.mockResolvedValueOnce({ ok: false, error: { code: "project_workspace_changed", message: "changed" } });
    await act(async () => button("paCreate.approve").click());
    expect(div.querySelector("[data-pa-create-error]")!.textContent).toBe("paCreate.refusal.workspaceChanged");
    decide.mockResolvedValueOnce({ ok: false, error: { code: "invalid_request", message: "workspace: directoryName must be one path segment" } });
    await act(async () => button("paCreate.approve").click());
    expect(div.querySelector("[data-pa-create-error]")!.textContent).toBe("workspace: directoryName must be one path segment");
  });

  it("an emptied name cannot be approved", async () => {
    const edit = div.querySelector('[data-pa-create-row="name"]')!.nextElementSibling!.querySelector("button")!;
    await act(async () => edit.click());
    await act(async () => type(div.querySelector('[data-pa-create-row="name"] input') as HTMLInputElement, " "));
    expect(button("paCreate.approveEdited").getAttribute("aria-disabled")).toBe("true");
    expect(button("paCreate.approveEdited").getAttribute("data-disabled-reason")).toBe("paCreate.reason.name");
  });

  it("removes the proposed first task with null, and can restore it", async () => {
    const edit = div.querySelector('[data-pa-create-row="task"]')!.nextElementSibling!.querySelector("button")!;
    await act(async () => edit.click());
    await act(async () => (div.querySelector("[data-pa-create-task-remove]") as HTMLButtonElement).click());
    expect(div.querySelector('[data-pa-create-changed="task"]')).not.toBeNull();
    await act(async () => (div.querySelector("[data-pa-create-task-restore]") as HTMLButtonElement).click());
    expect(div.querySelector('[data-pa-create-changed="task"]')).toBeNull();
    await act(async () => (div.querySelector("[data-pa-create-task-remove]") as HTMLButtonElement).click());
    await act(async () => button("paCreate.approveEdited").click());
    expect(decide.mock.calls[0]![5]).toEqual({ expectedProposalDigest: DIGEST, firstTask: null });
  });
});
