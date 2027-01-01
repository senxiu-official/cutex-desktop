// @vitest-environment jsdom
// 永久删除项目 (owner 2026-12-09, memory project-delete-projects / feedback-explain-lifecycle-actions): the dialog previews
// first (会删除 / 不会删除 with the folders / 项目编号), lists blockers in words with cutex's remediations as buttons,
// keeps 永久删除 from acting while blocked (saying why), confirms once, continues an interrupted delete with the very
// same request, and shows unknown codes as sent. Entries appear only where the host offers it to the owner.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDeleteActionResult, ProjectDeletePreview, ProjectDeletePreviewResult, ProjectDeleteRequest, ProjectDeleteResult } from "../src/shared/projectDelete";

const fx = vi.hoisted(() => ({
  features: new Set<string>(["project-permanent-delete-v1"]),
  previews: [] as ProjectDeletePreviewResult[],
  actions: [] as [string, string, number, number][],
  actionResult: { ok: true } as ProjectDeleteActionResult,
  deletes: [] as ProjectDeleteRequest[],
  deleteResults: [] as ProjectDeleteResult[],
  refreshed: [] as string[],
  toasts: [] as string[],
}));

vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ refreshHostSidebar: async (hostId: string) => void fx.refreshed.push(hostId) }));
  return {
    useApp,
    featuresOf: () => fx.features,
    hostApi: () => ({
      projectDeletePreview: async () => fx.previews.shift() ?? fx.previews[0],
      projectDeleteAction: async (projectId: string, digest: string, blocker: number, action: number) => (fx.actions.push([projectId, digest, blocker, action]), fx.actionResult),
      projectDelete: async (_projectId: string, request: ProjectDeleteRequest) => (fx.deletes.push(request), fx.deleteResults.shift()!),
      revealPath: async () => {},
    }),
  };
});
vi.mock("../src/renderer/src/lib/stopIdle", () => ({ hostLabel: (id: string) => `host:${id}` }));
// The project named in the title with its icon (docs/ui/identity.md): the mention records the look it was given.
vi.mock("../src/renderer/src/components/EntityIcon", () => ({
  EntityMention: ({ entity, children }: { entity: { kind: string; id: string; hostId: string; badge?: string; color?: string }; children: unknown }) =>
    h("span", { "data-mention": [entity.kind, entity.hostId, entity.id, entity.badge, entity.color].join("|") }, children as never),
}));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: (text: string) => void fx.toasts.push(text) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  ListRow: ({ title, actions, below }: { title: unknown; actions: unknown; below: unknown }) => h("div", { "data-list-row": "" }, title as never, actions as never, below as never),
}));
const words = (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
vi.mock("../src/renderer/src/i18n", () => ({ translate: words, useI18n: () => ({ t: words, locale: "en" }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const lib = await import("../src/renderer/src/lib/projectDelete");
const { ProjectDeleteDialog } = await import("../src/renderer/src/components/ProjectDeleteDialog");

const preview = (over: Partial<ProjectDeletePreview> = {}): ProjectDeletePreview => ({
  contractVersion: 1, projectId: "proto", projectRevision: 3, previewDigest: "dg-1",
  deletes: [{ kind: "project_record", count: 1, bytes: 100 }, { kind: "delegations", count: 4, bytes: 2048 }, { kind: "tasks", count: 0, bytes: 0 }, { kind: "future_kind", count: 2, bytes: null }],
  retainedPaths: [{ kind: "project_workspace", path: "D:\\work\\proto", hostId: "eva" }, { kind: "odd_dir", path: "/odd", hostId: "eva" }],
  blockers: [],
  ...over,
});
const busy = { code: "member_busy", target: { kind: "member", id: "m1", name: "Runner", hostId: "eva" }, actions: [{ code: "stop_member", method: "POST", path: "/v2/sessions/m1/cutex/requests", body: {} }] };
const manual = { code: "member_shadow_lock", target: { kind: "member", id: "m2", name: "Old", hostId: "eva" }, actions: [{ code: "purge", method: "POST", path: "/v2/admin/purge", body: {} }] };
const receipt = (actionId: string): ProjectDeleteResult => ({ ok: true, receipt: { contractVersion: 1, actionId, projectId: "proto", state: "complete", retainedPaths: [{ kind: "project_workspace", path: "D:\\work\\proto", hostId: "eva" }] } });

let host: HTMLDivElement, root: Root;
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); };
const click = async (sel: string) => { await act(async () => { $(sel)!.click(); }); await flush(); };

beforeEach(async () => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: vi.fn(function (this: HTMLDialogElement) { this.open = true; }) });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: vi.fn(function (this: HTMLDialogElement) { this.open = false; }) });
  fx.features = new Set(["project-permanent-delete-v1"]);
  fx.previews = []; fx.actions = []; fx.deletes = []; fx.deleteResults = []; fx.refreshed = []; fx.toasts = [];
  fx.actionResult = { ok: true };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(h(ProjectDeleteDialog)));
});
afterEach(async () => {
  lib.useProjectDelete.setState({ phase: "review", acting: null });
  lib.closeProjectDelete();
  await act(async () => root.unmount());
  host.remove();
});

const open = async () => { await act(async () => lib.openProjectDelete({ hostId: "local", projectId: "proto", name: "proto-lab" })); await flush(); };

describe("ProjectDeleteDialog", () => {
  it("previews in three parts: what goes (empty kinds in one line, unknown kinds with their code), what stays, the reserved id", async () => {
    fx.previews = [{ ok: true, preview: preview() }];
    await open();
    const deletes = $("[data-testid=project-delete-deletes]")!.textContent!;
    expect(deletes).toContain("projectDelete.kind.delegations(n=4)");
    expect(deletes).toContain("future_kind"); // unknown: generic words with the code
    expect(deletes).not.toContain("projectDelete.kind.tasks");
    expect($("[data-testid=project-delete-empty]")!.textContent).toContain("projectDelete.kindName.tasks");
    const keeps = $("[data-testid=project-delete-section-keeps]")!;
    expect(keeps.textContent).toContain("projectDelete.keepsHint");
    expect([...keeps.querySelectorAll("[data-testid=project-delete-path]")].map((li) => li.getAttribute("data-kind"))).toEqual(["project_workspace", "odd_dir"]);
    expect(keeps.textContent).toContain("odd_dir");
    expect(keeps.querySelectorAll("[data-testid=project-delete-copy]")).toHaveLength(2);
    expect($("[data-testid=project-delete-section-id]")!.textContent).toContain("projectDelete.idText(id=proto)");
    expect($("[data-testid=project-delete-confirm]")!.getAttribute("aria-disabled")).toBeNull();
  });

  it("blockers: words per code, cutex's remediation as a button (run by index, then a fresh preview), others manual with their code; 永久删除 says why it waits", async () => {
    fx.previews = [{ ok: true, preview: preview({ blockers: [busy, manual] }) }, { ok: true, preview: preview({ previewDigest: "dg-2", blockers: [manual] }) }];
    await open();
    const reasons = [...document.querySelectorAll("[data-testid=project-delete-reason]")];
    expect(reasons.map((r) => r.getAttribute("data-code"))).toEqual(["member_busy", "member_shadow_lock"]);
    expect(reasons[0]!.textContent).toBe("projectDelete.blocker.member_busy(name=Runner)");
    expect(reasons[1]!.textContent).toContain("member_shadow_lock");
    // The unknown, off-contract action is not a button: named with its code and path.
    expect(document.querySelectorAll("[data-testid=project-delete-action]")).toHaveLength(1);
    expect(document.body.textContent).toContain("purge POST /v2/admin/purge");
    const confirm = $("[data-testid=project-delete-confirm]")!;
    expect(confirm.getAttribute("aria-disabled")).toBe("true");
    expect(confirm.getAttribute("data-disabled-reason")).toBe("projectDelete.confirmBlocked");
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes).toEqual([]);
    await click("[data-action=stop_member]");
    expect(fx.actions).toEqual([["proto", "dg-1", 0, 0]]);
    expect(fx.refreshed).toContain("local");
    expect(document.querySelectorAll("[data-testid=project-delete-reason]")).toHaveLength(1);
  });

  it("a failed remediation stays on its row with the code", async () => {
    fx.previews = [{ ok: true, preview: preview({ blockers: [busy] }) }];
    fx.actionResult = { ok: false, error: { code: "turn_not_running", message: "nothing to stop", status: 409, uncertain: false } };
    await open();
    await click("[data-action=stop_member]");
    expect($("[data-testid=project-delete-row-error]")!.textContent).toContain("turn_not_running");
  });

  it("one confirmation deletes; the receipt lists the folders that stay", async () => {
    fx.previews = [{ ok: true, preview: preview() }];
    fx.deleteResults = [receipt("x")];
    await open();
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes).toHaveLength(1);
    expect(fx.deletes[0]!.previewDigest).toBe("dg-1");
    expect($("[data-testid=project-delete-dialog]")!.dataset.phase).toBe("done");
    expect($("[data-testid=project-delete-done]")!.textContent).toContain("projectDelete.doneText");
    expect($("[data-testid=project-delete-done]")!.querySelectorAll("[data-testid=project-delete-path]")).toHaveLength(1);
    expect(fx.toasts).toEqual(["projectDelete.deleted(name=proto-lab)"]);
  });

  it("names the project with the icon it had when the dialog opened, before and after the delete; unknown look: a grey letter", async () => {
    fx.previews = [{ ok: true, preview: preview() }];
    fx.deleteResults = [receipt("x")];
    await act(async () => lib.openProjectDelete({ hostId: "local", projectId: "proto", name: "proto-lab", badge: "PL", color: "teal" }));
    await flush();
    const title = () => $("[data-testid=project-delete-dialog] h2 [data-mention]");
    expect([title()?.getAttribute("data-mention"), title()?.textContent]).toEqual(["project|local|proto|PL|teal", "proto-lab"]);
    await click("[data-testid=project-delete-confirm]");
    expect($("[data-testid=project-delete-dialog]")!.dataset.phase).toBe("done");
    expect(title()?.getAttribute("data-mention")).toBe("project|local|proto|PL|teal");
    act(() => lib.closeProjectDelete());
    fx.previews = [{ ok: true, preview: preview() }];
    await open();
    expect(title()?.getAttribute("data-mention")).toBe("project|local|proto|p|gray");
  });

  it("an interrupted delete continues only with the same request (继续删除), and its code shows", async () => {
    fx.previews = [{ ok: true, preview: preview() }];
    await open();
    fx.deleteResults = [{ ok: false, error: { code: "outcome_unknown", message: "socket hang up", status: null, uncertain: true, resume: undefined } }];
    await click("[data-testid=project-delete-confirm]");
    const first = fx.deletes[0]!;
    expect($("[data-testid=project-delete-failure]")!.dataset.code).toBe("outcome_unknown");
    expect($("[data-testid=project-delete-failure]")!.textContent).toContain("projectDelete.uncertain");
    expect($("[data-testid=project-delete-confirm]")!.textContent).toBe("projectDelete.continue");
    fx.deleteResults = [receipt(first.actionId)];
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes).toEqual([first, first]);
    expect($("[data-testid=project-delete-dialog]")!.dataset.phase).toBe("done");
  });

  it("in progress elsewhere: continues the request cutex names; retry_required keeps ours", async () => {
    fx.previews = [{ ok: true, preview: preview() }];
    await open();
    const theirs = { actionId: "theirs", previewDigest: "dg-0" };
    fx.deleteResults = [{ ok: false, error: { code: "project_delete_in_progress", message: "", status: 409, uncertain: false, resume: theirs } }, receipt("theirs")];
    await click("[data-testid=project-delete-confirm]");
    expect($("[data-testid=project-delete-failure]")!.textContent).toContain("projectDelete.inProgress");
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes[1]).toEqual(theirs);
  });

  it("a stale preview is read again and needs a new look (no automatic resend)", async () => {
    fx.previews = [{ ok: true, preview: preview() }, { ok: true, preview: preview({ previewDigest: "dg-2" }) }];
    await open();
    fx.deleteResults = [{ ok: false, error: { code: "project_delete_preview_stale", message: "", status: 409, uncertain: false } }];
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes).toHaveLength(1);
    expect($("[data-testid=project-delete-stale]")).not.toBeNull();
    expect($("[data-testid=project-delete-confirm]")!.textContent).toBe("projectDelete.confirm");
    fx.deleteResults = [receipt("y")];
    await click("[data-testid=project-delete-confirm]");
    expect(fx.deletes[1]!.previewDigest).toBe("dg-2");
    expect(fx.deletes[1]!.actionId).not.toBe(fx.deletes[0]!.actionId);
  });

  it("a preview that cannot be read says why with the code and offers 重试; 410 means already deleted", async () => {
    fx.previews = [{ ok: false, error: { code: "project_not_found", message: "no project proto", status: 404, uncertain: false } }];
    await open();
    expect($("[data-testid=project-delete-load-error]")!.textContent).toContain("project_not_found");
    fx.previews = [{ ok: false, error: { code: "project_deleted", message: "", status: 410, uncertain: false } }];
    await act(async () => { await lib.loadProjectDeletePreview(); });
    await flush();
    expect($("[data-testid=project-delete-dialog]")!.dataset.phase).toBe("done");
    expect($("[data-testid=project-delete-done]")!.textContent).toContain("projectDelete.gone");
  });
});

describe("entries", () => {
  it("only on a host that offers project-permanent-delete-v1, to the owner", () => {
    expect(lib.projectDeleteMenuEntry({ hostId: "local", projectId: "p", name: "P" })?.label).toBe("projectDelete.menu");
    fx.features = new Set();
    expect(lib.projectDeleteMenuEntry({ hostId: "local", projectId: "p", name: "P" })).toBeNull();
    // A connection that is not the owner's (users: restricted) gets no entry either.
    fx.features = new Set(["project-permanent-delete-v1", "desktop:restricted"]);
    expect(lib.projectDeleteAvailable("local")).toBe(false);
  });
});
