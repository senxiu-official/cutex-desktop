// @vitest-environment jsdom
// A Shelf project page following the current conversation (lib/projectFollow, owner 2026-12-03).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
import { useApp } from "../src/renderer/src/store";
import { services } from "../src/renderer/src/modules/app";
import { setPaAgents } from "../src/renderer/src/lib/paNames";
import { contextProject, followedParams, openProjectInShelf, pickFollowed, selectedProject, shelfProjectParams, startProjectFollow, useFollowedParams } from "../src/renderer/src/lib/projectFollow";
import { sideItemOf, isContextualPane } from "../src/renderer/src/lib/paneKinds";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sidebar = { active: [], retired: [], hostRows: { a: { projectId: "alpha" }, b: { projectId: "beta" }, pa: { projectId: "pa-coord" }, solo: {} }, projects: { projects: [{ project_id: "alpha" }, { project_id: "beta" }, { project_id: "pa-coord" }] } };

describe("pure parts", () => {
  const A = { hostId: "h", projectId: "alpha" };
  const B = { hostId: "h", projectId: "beta" };
  it("the selected project wins; else the remembered one while it exists", () => {
    expect(pickFollowed(A, B, () => true)).toBe(A);
    expect(pickFollowed(null, B, () => true)).toBe(B);
    expect(pickFollowed(null, B, () => false)).toBeNull();
    expect(pickFollowed(null, null, () => true)).toBeNull();
  });
  it("followedParams: only `follow` pages change; tab and part kept; nothing to follow = 全部项目", () => {
    expect(followedParams({ project: "x", tab: "members" }, A)).toEqual({ project: "x", tab: "members" });
    expect(followedParams({ follow: "1", tab: "members", focus: "tree", project: "old", host: "o" }, A)).toEqual({ follow: "1", tab: "members", focus: "tree", project: "alpha", host: "h" });
    expect(followedParams({ follow: "1", tab: "members" }, null)).toEqual({ follow: "1" });
  });
  it("Shelf entries: a project is fixed, none follows", () => {
    expect(shelfProjectParams(A)).toEqual({ project: "alpha", host: "h" });
    expect(shelfProjectParams(null)).toEqual({ follow: "1" });
    expect(shelfProjectParams(undefined, { tab: "members" })).toEqual({ tab: "members", follow: "1" });
  });
});

describe("following the store", () => {
  let root: Root, host: HTMLDivElement, stop: () => void;
  beforeEach(() => {
    localStorage.clear();
    setPaAgents("local", []);
    useApp.setState({ selectedId: "a", selectedHost: "local", hosts: null, sidebar: sidebar as never, byHost: {} });
    stop = startProjectFollow();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    stop();
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });
  function Probe({ params }: { params: Record<string, string> }) {
    const shown = useFollowedParams(params);
    return h("div", null, shown.project ? `${shown.host ?? "-"}/${shown.project}/${shown.tab ?? ""}` : "all");
  }

  it("a following page shows the selected conversation's project; one outside a project keeps the last", () => {
    act(() => root.render(h(Probe, { params: { follow: "1", tab: "members" } })));
    expect(host.textContent).toBe("local/alpha/members");
    act(() => useApp.setState({ selectedId: "b" }));
    expect(host.textContent).toBe("local/beta/members");
    act(() => useApp.setState({ selectedId: "solo" }));
    expect(host.textContent).toBe("local/beta/members");
  });
  it("a page without `follow` keeps its own project", () => {
    act(() => root.render(h(Probe, { params: { project: "beta" } })));
    expect(host.textContent).toBe("-/beta/");
    act(() => useApp.setState({ selectedId: "a" }));
    expect(host.textContent).toBe("-/beta/");
  });
  it("nothing selected or remembered: 全部项目", () => {
    stop();
    localStorage.clear();
    useApp.setState({ selectedId: "solo" });
    stop = startProjectFollow();
    expect(contextProject(useApp.getState())).toBeNull();
    act(() => root.render(h(Probe, { params: { follow: "1", tab: "members" } })));
    expect(host.textContent).toBe("all");
  });
  it("the last project survives a restart under the former 项目视图 key and a removed one is ignored", () => {
    expect(JSON.parse(localStorage.getItem("cutex-desktop.project-view.last-project")!)).toEqual({ hostId: "local", projectId: "alpha" });
    stop();
    useApp.setState({ selectedId: "solo" });
    stop = startProjectFollow();
    expect(contextProject(useApp.getState())).toEqual({ hostId: "local", projectId: "alpha" });
    useApp.setState({ sidebar: { ...sidebar, projects: { projects: [] } } as never });
    expect(contextProject(useApp.getState())).toBeNull();
  });
  it("project ids stay scoped to their host", () => {
    useApp.setState({ selectedHost: "remote", selectedId: "a", byHost: { remote: { sidebar } } as never });
    expect(contextProject(useApp.getState())).toEqual({ hostId: "remote", projectId: "alpha" });
    useApp.setState({ selectedHost: "local", selectedId: "solo" });
    expect(contextProject(useApp.getState())).toEqual({ hostId: "remote", projectId: "alpha" });
  });
  it("an assistant's coordination project is not followed: the last project stays", () => {
    setPaAgents("local", [{ sessionId: "pa", assistantId: "x", coordinationProjectId: "pa-coord", name: "小爱" }]);
    useApp.setState({ selectedId: "pa" });
    expect(selectedProject(useApp.getState())).toBeNull();
    expect(contextProject(useApp.getState())).toEqual({ hostId: "local", projectId: "alpha" });
  });

  it("openProjectInShelf: the page kind in the Shelf (follow without a project); no Shelf → the page, not following", () => {
    const open = vi.spyOn(services.side, "open").mockReturnValue({ status: "opened", instanceId: "i", where: "card", pageId: null, reused: true });
    openProjectInShelf(null);
    expect(open).toHaveBeenLastCalledWith("page:projects.page", { follow: "1" }, { focus: true, reveal: true });
    openProjectInShelf({ hostId: "h", projectId: "p" });
    expect(open).toHaveBeenLastCalledWith("page:projects.page", { project: "p", host: "h" }, { focus: true, reveal: true });
    open.mockReturnValue({ status: "unavailable", reason: "unknown-kind" });
    const page = vi.spyOn(services.ui, "openPage").mockImplementation(() => {});
    openProjectInShelf(null);
    expect(page).toHaveBeenCalledWith("projects.page", {});
  });
});

it("only unbound pane adapters opt into opening their context automatically", () => {
  const kind = (binding: string) => ({ id: "test.pane", titleKey: "test", binding, instances: "single", parseParams: () => ({}), init: () => ({}), Body: () => null, useTitle: () => ({ title: "test" }), icon: () => null }) as never;
  expect(isContextualPane(sideItemOf(kind("none")))).toBe(true);
  expect(isContextualPane(sideItemOf(kind("host")))).toBe(false);
  expect(isContextualPane(sideItemOf(kind("agent")))).toBe(false);
});
