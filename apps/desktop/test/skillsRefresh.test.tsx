// @vitest-environment jsdom
// 运行时配置 → 技能 → 刷新: a plain skills/list answers from the app-server's cache, so a skill just put in ~/.agents/skills
// stayed hidden. 刷新 has to make Codex scan the folders again (forceReload: true) before it reads the list; opening the
// page must not. While it waits the button says so and takes no second click.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const skill = (name: string) => ({ name, path: `C:\\Users\\o\\.agents\\skills\\${name}\\SKILL.md`, description: name, enabled: true, scope: "user" });
  // `cached` is what the app-server remembers, `disk` what is really there; only a forced scan copies one to the other.
  const state = { disk: [] as string[], cached: [] as string[], scans: [] as boolean[], hold: null as Promise<void> | null, fail: null as string | null };
  const codexRequest = async (method: string, params?: { forceReload?: boolean }) => {
    if (method !== "skills/list") return {};
    const force = params?.forceReload === true;
    state.scans.push(force);
    if (force) {
      if (state.hold) await state.hold;
      if (state.fail) throw new Error(state.fail);
      state.cached = [...state.disk];
    }
    return { data: [{ cwd: "C:\\", skills: state.cached.map(skill), errors: [] }] };
  };
  return { state, api: { codexRequest, skillArchives: async () => ({ archives: [] }) } };
});
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  useTargetApi: () => fx.api,
  useTargetFeatures: () => new Set<string>(),
  useTargetHostId: () => "local",
}));
vi.mock("../src/renderer/src/components/settings/FollowShared", () => ({ FollowSharedSection: () => null, FollowSharedLink: () => null }));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ locale: "zh-CN", t: (key: string) => key }), translate: (key: string) => key };
});

import { SkillsPage } from "../src/renderer/src/components/settings/CapabilitiesSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const rescanned = vi.fn();
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="settings.reload"]')!;
const open = async () => { await act(async () => root.render(h<{ onRescanned(): void }>(SkillsPage, { onRescanned: rescanned }))); await flush(); };

beforeEach(() => {
  Object.assign(fx.state, { disk: ["pdf"], cached: ["pdf"], scans: [], hold: null, fail: null });
  rescanned.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("opening the page reads the cached list; 刷新 scans the folders first, then reads, and the new skill shows", async () => {
  fx.state.disk = ["pdf", "relay-ops"];
  await open();
  expect(fx.state.scans).toEqual([false]);
  expect(host.textContent).not.toContain("relay-ops");
  await act(async () => button().click());
  await flush();
  expect(fx.state.scans).toEqual([false, true, false]);
  expect(host.textContent).toContain("relay-ops");
  expect(rescanned).toHaveBeenCalledTimes(1);
});

it("the empty list's 刷新 scans too", async () => {
  Object.assign(fx.state, { disk: ["relay-ops"], cached: [] });
  await open();
  expect(host.textContent).toContain("codex-config.skills.none");
  await act(async () => button().click());
  await flush();
  expect(fx.state.scans).toEqual([false, true, false]);
  expect(host.textContent).toContain("relay-ops");
});

it("while the scan runs the button is busy and a second click sends nothing", async () => {
  let release!: () => void;
  fx.state.hold = new Promise((r) => { release = r; });
  await open();
  expect(button().getAttribute("aria-busy")).toBeNull();
  await act(async () => button().click());
  expect(button().getAttribute("aria-busy")).toBe("true");
  expect(button().querySelector(".animate-spin")).not.toBeNull();
  await act(async () => button().click());
  expect(fx.state.scans).toEqual([false, true]);
  release();
  await flush();
  expect(button().getAttribute("aria-busy")).toBeNull();
  expect(fx.state.scans).toEqual([false, true, false]);
});

it("a scan that fails says so instead of passing the cached list off as refreshed, and can be tried again", async () => {
  fx.state.fail = "app-server is gone";
  await open();
  await act(async () => button().click());
  await flush();
  expect(host.textContent).toContain("app-server is gone");
  expect(host.textContent).toContain("pdf");
  expect(fx.state.scans).toEqual([false, true]);
  expect(rescanned).not.toHaveBeenCalled();
  Object.assign(fx.state, { fail: null, disk: ["pdf", "relay-ops"] });
  await act(async () => button().click());
  await flush();
  expect(host.textContent).not.toContain("app-server is gone");
  expect(host.textContent).toContain("relay-ops");
});
