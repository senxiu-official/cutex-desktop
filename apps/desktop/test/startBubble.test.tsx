// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StartBubble } from "../src/renderer/src/modules/start/StartBubble";
import { FirstConversationHint, chooseAgentFolder } from "../src/renderer/src/components/FirstConversationHint";
import { noteAppLaunch, noteFirstAgent, reloadStartState, reopenTryNext } from "../src/renderer/src/lib/startState";
import type { InputRecord } from "@cutex-desktop/protocol";
import { conversationProgress, ownerTurns, preparedFolder, suggestion } from "../src/renderer/src/lib/firstConversation";
import type { TimelineState } from "../src/renderer/src/lib/timeline";
import { useI18n } from "../src/renderer/src/i18n";

const fx = vi.hoisted(() => ({
  state: {
    daemon: { kind: "connected" }, hosts: { active: "local" }, features: new Set<string>(),
    sidebar: { active: [{ cutexSessionId: "a1", displayName: "Helper" }], projects: { projects: [] } },
    openPage: vi.fn(),
  },
  replay: vi.fn(), pick: vi.fn(), confirm: vi.fn(), blocked: false,
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (s: typeof fx.state) => unknown) => select(fx.state), { getState: () => fx.state }),
}));
vi.mock("../src/renderer/src/lib/remoteMode", () => ({ pickDirectory: fx.pick, folderPickBlockedOn: () => fx.blocked }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/guides", () => ({ replayGuide: fx.replay }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let div: HTMLDivElement;
const q = (sel: string) => div.querySelector<HTMLElement>(sel);
beforeEach(() => {
  vi.clearAllMocks();
  fx.blocked = false;
  localStorage.clear();
  reloadStartState();
  noteFirstAgent({ hostId: "local", sessionId: "a1" });
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

function show(status: string, count = 1, draft = "", sessionId = "a1", inProject = false) {
  const turns = Array.from({ length: count }, (_, i) => ({ id: String(i), status, entryIds: ["u" + i, "a" + i] }));
  const entries = new Map<string, unknown>();
  turns.forEach(({ id }) => {
    entries.set("u" + id, { kind: "user", text: "Hi" });
    entries.set("a" + id, { kind: "agent", text: "Hello", streaming: status === "inProgress" });
  });
  const timeline = { turns, entries } as unknown as TimelineState;
  act(() => root.render(h("div", null, h(StartBubble), h(FirstConversationHint, {
    hostId: "local", sessionId, timeline, cwd: "/work", draft, inProject, canCreate: true,
  }))));
}

it("waits for the first completed reply, then offers only one dismissible suggestion", () => {
  show("completed", 1, "", "someone-else");
  expect(q("[data-start-bubble]")).toBeNull();
  for (const status of ["failed", "interrupted", "inProgress"]) {
    show(status);
    expect(q("[data-start-bubble]")).toBeNull();
  }
  show("completed");
  expect(q("[data-start-bubble]")?.textContent).toBe("start.next.titlestart.next.side.title");
  expect(q("[data-try-next],[data-guides-ask],[data-start-card]")).toBeNull();
  expect(fx.replay).not.toHaveBeenCalled();
  expect(q("[data-start-bubble-project]")).toBeNull();
  expect(q("[data-start-progress]")).toBeNull();
  act(() => q('[title="start.next.dismiss"]')!.click());
  act(() => reloadStartState());
  show("completed", 2);
  expect(q("[data-start-bubble]")).toBeNull();
  act(() => reopenTryNext());
  expect(q("[data-start-bubble]")).toBeNull();
});

it("never expands into a full list after three launches and opens only the explicit Shelf guide", () => {
  for (let i = 0; i < 3; i++) noteAppLaunch();
  show("completed");
  expect(div.querySelectorAll("[data-start-bubble] button")).toHaveLength(2);
  expect(q("[data-try-next],[data-guides-ask],[data-try-next-more]")).toBeNull();
  act(() => q("[data-start-bubble] button")!.click());
  expect(fx.replay).toHaveBeenCalledExactlyOnceWith("panel.shelf");
  expect(fx.state.openPage).not.toHaveBeenCalled();
  expect(q("[data-start-bubble]")).toBeNull();
});

it("suggests a project after three successful exchanges or long-term intent, never inside a project", () => {
  show("completed", 2);
  expect(q("[data-start-suggestion]")).toBeNull();
  show("completed", 2, "帮我长期做市场调研");
  expect(q("[data-start-suggestion=project]")).toBeTruthy();
  show("completed", 3, "", "a1", true);
  expect(q("[data-start-suggestion]")).toBeNull();
  show("completed", 3);
  act(() => q("[data-start-suggestion=project] button")!.click());
  expect(fx.state.openPage).toHaveBeenCalledWith("projects.page", { host: "local", project: "__new__", from: "start" });
  expect(q("[data-start-suggestion]")).toBeNull();
  expect(suggestion("Hi", 3, false, false, false)).toBeNull();
});

it("a file mention is a suggestion only and dismissal survives a reload", () => {
  show("completed", 1, "看看这份代码");
  expect(q("[data-start-suggestion=folder]")).toBeTruthy();
  expect(fx.pick).not.toHaveBeenCalled();
  act(() => q("[data-start-suggestion] button:last-child")!.click());
  act(() => reloadStartState());
  expect(q("[data-start-suggestion]")).toBeNull();
});

it("never opens a form on a blocked picker, cancel or refusal, and binds the trusted path to this host", async () => {
  const { t } = useI18n();
  fx.blocked = true;
  await chooseAgentFolder("remote", t);
  expect(fx.pick).not.toHaveBeenCalled();
  fx.blocked = false;
  fx.pick.mockResolvedValueOnce(null).mockResolvedValue("/chosen");
  await chooseAgentFolder("remote", t);
  expect(fx.confirm).not.toHaveBeenCalled();
  fx.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await chooseAgentFolder("remote", t);
  expect(fx.state.openPage).not.toHaveBeenCalled();
  await chooseAgentFolder("remote", t);
  expect(fx.pick).toHaveBeenLastCalledWith(undefined, "remote");
  expect(fx.state.openPage).toHaveBeenCalledExactlyOnceWith("agent-config.newAgent", { host: "remote", folderChoice: expect.any(String) });
  const { folderChoice } = fx.state.openPage.mock.calls[0]![1];
  expect(preparedFolder("other", folderChoice)).toBeUndefined();
  expect(preparedFolder("remote", "fake")).toBeUndefined();
  expect(preparedFolder("remote", folderChoice)).toBe("/chosen");
});

it("joins a ledger-only owner input by turn once, ignoring bus wakeups and queued inputs", () => {
  const timeline = {
    turns: [{ id: "t", status: "completed", entryIds: ["u", "a"] }],
    entries: new Map<string, unknown>([
      ["u", { kind: "user", clientId: "agent-bus-wake-mock", text: "Read your messages" }],
      ["a", { kind: "agent", text: "Ready" }],
    ]),
  } as unknown as TimelineState;
  const record = { kind: "owner", inputId: "x", turnId: "t", preview: "my file" };
  const progress = (surface: string) => conversationProgress(timeline,
    ownerTurns(new Map([["x", { ...record, surface } as InputRecord]])));
  expect(progress("nextUp")).toEqual({ replies: 0, latest: "" });
  expect(progress("timeline")).toEqual({ replies: 1, latest: "my file" });
  timeline.entries.set("u", { kind: "user", text: "my file", id: "u", turnId: "t" });
  expect(progress("timeline").replies).toBe(1);
});
