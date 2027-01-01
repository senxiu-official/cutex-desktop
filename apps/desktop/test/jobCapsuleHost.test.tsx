// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { JobRow } from "../src/shared/ipc";
import { ConversationScope } from "../src/renderer/src/lib/conversationScope";
import { I18nProvider, translate } from "../src/renderer/src/i18n";
import { JobsBody } from "../src/renderer/src/modules/jobs/JobStatus";
import { useJobsStatus } from "../src/renderer/src/modules/jobs/useJobsStatus";
import { closeDialog, closeMenu, runAction, useOverlayState } from "../src/renderer/src/lib/contextMenu";
import { closeJobOutput, refreshHostJobs, useJobs, useJobOutputView, useHostJobs } from "../src/renderer/src/lib/jobStore";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { useApp } from "../src/renderer/src/store";

const remote = vi.hoisted(() => ({
  projectMutation: vi.fn(async () => ({})),
  jobs: vi.fn(), cancelJob: vi.fn(async () => ({ ok: true })),
  jobServiceCapabilities: vi.fn(async () => ({ ok: true, value: { humanOperations: ["cancel", "readOutput"] } })),
}));
const route = vi.hoisted(() => ({ replaced: false }));
const replacement = vi.hoisted(() => ({
  ...remote, cancelJob: vi.fn(async () => ({ ok: true })), projectMutation: vi.fn(async () => ({})),
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, bridge: { on: () => () => {} }, apiFor: (host: string) => host === "other" ? route.replaced ? replacement : remote : {},
}));
vi.mock("../src/renderer/src/modules/react", async original => ({ ...await original<object>(), useModuleEnabled: () => false }));
vi.mock("../src/renderer/src/lib/componentView", async original => ({ ...await original<object>(), useComponentUsable: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each(["job", "archive"])("invalidates a non-focus %s menu before, during or immediately after confirmation on reconnect", async (kind) => {
  const { jobMenu } = await import("../src/renderer/src/lib/jobMenu");
  const { projectPageMenu } = await import("../src/renderer/src/lib/projectMenus");
  remote.jobs.mockResolvedValue({ ok: true, value: { data: [] } });
  const root = createRoot(document.createElement("div"));
  let overlay!: ReturnType<typeof useOverlayState>;
  function Probe() { overlay = useOverlayState(); return null; }
  const job: JobRow = { sessionId: "agent", jobId: "same", actionId: "remote action", state: "running", revision: 8, createdAt: 10, updatedAt: 11 };
  const project = { project_id: "p1", lifecycle: "active", authority_epoch: 3, project_revision: 7, active_member_count: 1, presentation: { display_name: "Team", badge_label: "T", color: "blue", revision: 1 } };
  const state = { epoch: "a", daemon: { kind: "connected" }, features: new Set(["job-service", "project-archive-members"]), featuresKnown: true, sidebar: { active: [], retired: [], hostRows: {}, projects: { projects: [project] } } };
  function reconnect() {
    useApp.setState({ byHost: {} } as never);
    fireHostReset("other");
    route.replaced = true;
    useApp.setState({ byHost: { other: { ...state, epoch: "replacement" } } } as never);
  }
  await act(async () => root.render(h(Probe)));
  try {
    for (const stage of ["before", "during", "after"]) {
      route.replaced = false;
      useApp.setState({ hosts: null, byHost: { other: state }, refreshHostSidebar: vi.fn(async () => {}) } as never);
      const entries = kind === "job" ? jobMenu(job, translate, id => id, { cancel: true, output: false }, { hostId: "other" }) : projectPageMenu("other", "p1", translate);
      const label = translate(kind === "job" ? "jobs.cancel" : "projects.archive");
      const entry = entries.find(item => item && item !== "separator" && item.label.startsWith(label));
      if (!entry || entry === "separator") throw new Error(`missing ${kind}`);
      if (stage === "before") act(reconnect);
      let dispatched!: Promise<void>;
      await act(async () => { dispatched = runAction(entry); });
      if (stage !== "before") {
        const dialog = overlay.dialog;
        if (dialog?.kind !== "confirm") throw new Error(`missing ${kind} confirmation`);
        if (kind === "archive") expect(dialog.check).toBeDefined();
        act(() => fireHostReset("unrelated"));
        expect(overlay.dialog).toBe(dialog);
        act(() => {
          if (stage === "after") {
            dialog.resolve(true);
            closeDialog();
          }
          reconnect();
        });
        expect(overlay.dialog).toBeNull();
        dialog.resolve(true);
      }
      expect(overlay.dialog).toBeNull();
      await dispatched;
      for (const api of [remote, replacement]) {
        expect(api.cancelJob).not.toHaveBeenCalled();
        expect(api.projectMutation).not.toHaveBeenCalled();
      }
    }
  } finally {
    route.replaced = false;
    act(() => { closeDialog(); root.unmount(); });
  }
});

it("reads jobs, capabilities, output, context menu and armed cancel on the pane's host, not the focus host", async () => {
  const job: JobRow = { sessionId: "agent", jobId: "same", actionId: "remote action", state: "running", revision: 8, createdAt: 10, updatedAt: 11 };
  remote.jobs.mockResolvedValue({ ok: true, value: { data: [job], nextCursor: null } });
  useJobs.setState({ byId: { same: { ...job, actionId: "local action", revision: 1 } }, caps: { humanOperations: [] } });
  useApp.setState({ features: new Set(["job-service"]), byHost: { other: { features: new Set(["job-service"]) } } } as never);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let overlay!: ReturnType<typeof useOverlayState>;
  function Capsule() {
    overlay = useOverlayState();
    const status = useJobsStatus(job.sessionId);
    return status && h(JobsBody, { sessionId: job.sessionId, data: status.data });
  }
  const scope = { paneId: "second", focused: false, visible: true, sessionId: job.sessionId, hostId: "other" };
  try {
    await act(async () => root.render(h(I18nProvider, null, h(ConversationScope.Provider, { value: scope }, h(Capsule)))));
    expect(container.textContent).toContain("remote action");
    expect(container.textContent).not.toContain("local action");
    expect(remote.jobs).toHaveBeenCalledWith(expect.objectContaining({ query: "agent" }));
    const main = container.querySelector<HTMLButtonElement>("[data-capsule-row] button")!;
    act(() => main.click());
    expect(useJobOutputView.getState()).toMatchObject({ jobId: job.jobId, hostId: scope.hostId });
    closeJobOutput();
    act(() => void main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    const cancel = overlay.menu!.items.find(item => item !== "separator" && item.label === translate("jobs.cancel"));
    if (!cancel || cancel === "separator") throw new Error("missing cancel");
    await act(async () => { closeMenu(); await cancel.onSelect(); });
    expect(remote.cancelJob).toHaveBeenCalledExactlyOnceWith("same", 8);
    act(() => container.querySelectorAll("button")[1]!.click());
    expect(remote.cancelJob).toHaveBeenCalledTimes(1);
    await act(async () => container.querySelectorAll("button")[1]!.click());
    expect(remote.cancelJob).toHaveBeenCalledTimes(2);
    expect(remote.cancelJob).toHaveBeenLastCalledWith("same", 8);
  } finally {
    act(() => root.unmount());
    closeMenu();
    closeJobOutput();
    useJobs.getState().reset();
    useHostJobs.setState({ byHost: {} });
    container.remove();
  }
});

it("cannot restore another host's stale agent read after reconnect", async () => {
  let finish!: (value: unknown) => void;
  remote.jobs.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  useHostJobs.setState({ byHost: { other: { rows: [], caps: {}, error: null } } });
  const read = refreshHostJobs("other", "agent");
  fireHostReset("other");
  finish({ ok: true, value: { data: [{ sessionId: "agent", jobId: "late" }] } });
  await read;
  expect(useHostJobs.getState().byHost.other).toBeUndefined();
});
