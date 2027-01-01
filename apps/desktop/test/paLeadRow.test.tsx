// @vitest-environment jsdom
// 个人助理 group rows (owner 2026-11-28): a PA row is laid out exactly like a Director's row — same avatar size, same
// lines and padding — in every 消息预览 mode, online or offline.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const notRepo = { isRepo: false, branch: null, upstream: null, ahead: null, behind: null, head: null, files: [] };
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : m === "gitStatus" ? () => Promise.resolve(notRepo) : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({ ...(await importOriginal<object>()), useOpenPage: () => null, usePageOf: () => null, useSlot: () => [] }));

import type { SessionResource } from "@cutex-desktop/protocol";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { AgentRowButton, OfflineRow } from "../src/renderer/src/components/AgentRows";

const session = (id: string, status: "online" | "offline"): SessionResource => ({
  cutexSessionId: id, displayName: id, formalAgentName: id, registrationClass: null, lifecycle: "active", revision: 1, cwd: `/w/${id}`, note: null, avatar: null,
  profile: "gamma", configuredProfile: "gamma", launchedProfile: "gamma", native: { threadId: `t-${id}`, schema: null }, runtime: { status }, activity: { lastConversationAt: "2026-11-28T05:00:00Z" },
}) as unknown as SessionResource;
const row = (id: string, isDirector: boolean, status: "online" | "offline" = "online") => ({ id, name: id, subtitle: "", status: status === "online" ? "idle" : "offline", isDirector, pinned: false, lastActivity: 0, profile: null, color: null, session: session(id, status) });

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  useApp.setState({ hosts: null, selectedId: null, sidebar: { active: [], retired: [], hostRows: {}, projects: { projects: [] } } as never, features: new Set(), byHost: {} as never });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const render = async (node: ReactNode) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
};
/** What a row's layout is made of: lines, row classes, the avatar's size. */
const metrics = (el: Element) => {
  const avatar = el.querySelector<HTMLElement>("[data-avatar-col] [style*='width']") ?? el.querySelector<HTMLElement>("[data-avatar-col] *");
  return { im: el.hasAttribute("data-row-im"), cls: el.className.replace(/\b(bg-selected|hover:bg-hover|opacity-50|grayscale)\b/g, "").trim(), avatar: avatar?.getAttribute("style") ?? "", col: el.querySelector<HTMLElement>("[data-avatar-col]")?.getAttribute("style") ?? "" };
};

describe("个人助理 rows match a Director row", () => {
  it("keeps both the regular row and its offline snapshot on the row's host", async () => {
    const local = { ...session("same", "online"), runtimeDefaults: { model: "gpt-5" } };
    const other = { ...session("same", "offline"), runtimeDefaults: { model: "claude-opus-4" } };
    const sidebar = { active: [local], retired: [], projects: null, hostRows: {} };
    useApp.setState({ sidebar, byHost: { ssh: { features: new Set(), sidebar: { ...sidebar, active: [other] } } } } as never);
    const member = { ...row("same", false, "offline"), session: other, hostId: "ssh" } as never;
    await render(h(AgentRowButton, { row: member }));
    const frame = () => container.querySelector("[data-avatar-col] [data-avatar-frame]")?.getAttribute("data-avatar-frame");
    expect(frame()).toBe("claude");
    useApp.setState({ byHost: { ssh: { features: new Set(), sidebar: { ...sidebar, active: [other], cached: true } } } } as never);
    await render(h(OfflineRow, { row: member }));
    expect(frame()).toBe("claude");
    expect(container.querySelector("[data-avatar-fade]")).not.toBeNull();
    act(() => { useApp.setState({ byHost: {} }); });
    expect(frame()).not.toBe("openai");
  });

  for (const mode of ["director", "all", "off"] as const) {
    it(`消息预览 ${mode}: same lines, padding and avatar size as the Director (online and offline PAs)`, async () => {
      setUiPref("rowPreview", mode);
      await render(h("div", null, h(AgentRowButton, { row: row("dir", true) as never }), h(AgentRowButton, { row: row("pa", false) as never, lead: true }), h(AgentRowButton, { row: row("pa-off", false, "offline") as never, lead: true }), h(AgentRowButton, { row: row("member", false) as never })));
      const [dir, pa, paOff, member] = [...container.querySelectorAll("[data-row-selectable]")];
      expect(metrics(pa!)).toEqual(metrics(dir!));
      expect(metrics(paOff!).avatar).toBe(metrics(dir!).avatar);
      expect(metrics(paOff!).im).toBe(metrics(dir!).im);
      expect(pa!.hasAttribute("data-row-lead")).toBe(true);
      // An ordinary member keeps its own layout under 「主管」 (one line).
      if (mode === "director") expect(metrics(member!).im).toBe(false);
      expect(metrics(dir!).im).toBe(mode !== "off");
      expect(metrics(dir!).avatar).toContain(mode === "off" ? "20px" : "32px");
    });
  }
});
