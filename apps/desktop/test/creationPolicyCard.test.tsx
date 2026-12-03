// @vitest-environment jsdom
// 设置 → 建项目 (r307, Alice 12-01): the complete policy is saved at the shown revision (removing a root that was the
// default falls back to cutex's), turning 自动批准 on takes a second click, cutex's root refusal shows in words, and a
// host without the feature shows nothing.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaView } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
const update = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ updateAssistant: update, refreshAssistant: vi.fn(async () => {}) }));
const pick = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ folderDialog: pick }));

const { CreationPolicyCard } = await import("../src/renderer/src/modules/personal-assistants/CreationPolicyCard");

const view = {
  assistant: { id: "pa-1", revision: 7, config: { name: "Life" }, projectCreation: { autoConfirm: false, allowedWorkspaceRoots: [{ path: "D:\\Projects", identity: "i1" }, { path: "D:\\Research", identity: "i2" }], defaultProjectRoot: { path: "D:\\Research", identity: "i2" } } },
} as unknown as PaView;
const host = { hostId: "local", online: true, featureSet: new Set(["personal-assistants-project-creation-v1"]) } as never;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (props: Record<string, unknown> = {}) => act(async () => root.render(h(CreationPolicyCard, { hostId: "local", view, host, readOnly: false, ...props })));
const button = (text: string) => [...div.querySelectorAll("button")].find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text) as HTMLButtonElement;

beforeEach(() => {
  update.mockReset();
  update.mockResolvedValue(view);
  pick.mockReset();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the project creation settings", () => {
  it("shows nothing on a host without the feature", async () => {
    await render({ host: { hostId: "local", online: true, featureSet: new Set() } });
    expect(div.innerHTML).toBe("");
  });

  it("saves the complete policy; removing the default root falls back to cutex's", async () => {
    await render();
    expect(div.querySelectorAll("[data-pa-creation-root]").length).toBe(2);
    await act(async () => div.querySelector('[data-pa-creation-root="D:\\\\Research"] button')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => button("personal-assistants.form.save").click());
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![2]).toEqual({ kind: "projectCreation", policy: { autoConfirm: false, allowedWorkspaceRoots: ["D:\\Projects"], defaultProjectRoot: null } });
  });

  it("adds a folder once; a second time says it is listed", async () => {
    await render();
    pick.mockResolvedValue("E:\\Notes");
    await act(async () => button("personal-assistants.creationPolicy.add").click());
    expect(div.querySelector('[data-pa-creation-root="E:\\\\Notes"]')).not.toBeNull();
    pick.mockResolvedValue("E:\\Notes");
    await act(async () => button("personal-assistants.creationPolicy.add").click());
    expect(div.querySelector("[data-pa-creation-policy-note]")!.textContent).toBe("personal-assistants.creationPolicy.duplicate");
    expect(div.querySelectorAll("[data-pa-creation-root]").length).toBe(3);
  });

  it("turning 自动批准 on takes a second click; cutex's root refusal shows in words", async () => {
    await render();
    await act(async () => (div.querySelector('[role="switch"], input[type="checkbox"]') as HTMLElement).click());
    const save = div.querySelector('[data-testid="pa-creation-policy-save"]') as HTMLButtonElement;
    expect(save).not.toBeNull();
    await act(async () => save.click());
    expect(update).not.toHaveBeenCalled();
    update.mockRejectedValueOnce(new Error("invalid_workspace_root: workspace root does not exist"));
    await act(async () => (div.querySelector('[data-testid="pa-creation-policy-save"]') as HTMLButtonElement).click());
    expect(update.mock.calls[0]![2]).toMatchObject({ policy: { autoConfirm: true } });
    expect(div.querySelector("[data-pa-creation-policy-note]")!.textContent).toBe("paCreate.refusal.invalidRoot");
  });
});
