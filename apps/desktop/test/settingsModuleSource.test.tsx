// @vitest-environment jsdom
// An optional module's settings section names its module (owner 2026-12-17, settings-rules §7): 「模块 · 名字」 after the
// section's title, a link to 模块 › that module; a required (core) module's section has none, nor do cards nested
// in the section. A `hostPart` section renders in the Settings host's part (the page header's host picker).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ opened: [] as unknown[][], entries: [] as unknown[] }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key) }) }));
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => fx.entries, useOpenPage: () => () => {}, usePageOf: () => null }));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ modules: [{ id: "opt", titleKey: "opt.title" }, { id: "named", titleKey: "x", displayName: "Named Pack" }, { id: "core", titleKey: "core.title", required: true }] }),
  services: { ui: { openSettings: (...args: unknown[]) => fx.opened.push(args) } },
}));
vi.mock("../src/renderer/src/lib/settingsGateView", () => ({ useSettingsGateTarget: () => null }));
vi.mock("../src/renderer/src/lib/hostGatingView", () => ({ capabilitiesOf: () => [] }));
vi.mock("../src/renderer/src/components/SettingsHostFrame", () => ({ SettingsHostPart: ({ children }: { children: React.ReactNode }) => h("div", { "data-test-host-part": "" }, children) }));

const { SettingsSections } = await import("../src/renderer/src/modules/Outlet");
const { Section } = await import("../src/renderer/src/components/settings/Form");

const entry = (moduleId: string, id: string, extra: object = {}) => ({
  moduleId,
  mode: "show",
  missing: [],
  waiting: false,
  item: { id, page: "appearance", titleKey: `${id}.title`, ...extra, Section: () => h(Section, { title: `${id} card` }, h(Section, { title: `${id} inner`, sub: true }, h("p", null, "row"))) },
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fx.opened.length = 0;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const card = (title: string) => [...host.querySelectorAll("section")].find((s) => s.querySelector("h3")?.textContent === title)!;
const tagOf = (title: string) => card(title).querySelector(":scope > div [data-settings-card-title] [data-module-source]");

describe("module source tag", () => {
  it("an optional module's section names its module after the title; a required one's does not; nested cards do not repeat it", () => {
    fx.entries = [entry("opt", "opt.section"), entry("named", "named.section"), entry("core", "core.section")];
    act(() => root.render(h(SettingsSections, { page: "appearance" as never })));
    expect(tagOf("opt.section card")?.textContent).toBe("modules.source(opt.title)");
    expect(tagOf("named.section card")?.textContent).toBe("modules.source(Named Pack)");
    expect(tagOf("core.section card")).toBeNull();
    expect(card("opt.section inner").querySelector("[data-module-source]")).toBeNull();
    expect(host.querySelectorAll("[data-module-source]")).toHaveLength(2);
  });

  it("opens 模块 at the module's row", () => {
    fx.entries = [entry("opt", "opt.section")];
    act(() => root.render(h(SettingsSections, { page: "appearance" as never })));
    act(() => host.querySelector<HTMLButtonElement>("[data-module-source]")!.click());
    expect(fx.opened).toEqual([["modules", { anchor: "module-opt" }]]);
  });

  it("a hostPart section renders in the Settings host's part; others do not", () => {
    fx.entries = [entry("opt", "opt.section", { hostPart: true }), entry("named", "named.section")];
    act(() => root.render(h(SettingsSections, { page: "appearance" as never })));
    expect(card("opt.section card").closest("[data-test-host-part]")).not.toBeNull();
    expect(card("named.section card").closest("[data-test-host-part]")).toBeNull();
  });
});
