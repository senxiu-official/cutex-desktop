// @vitest-environment jsdom
// The r318 appearance contract (cutex feat/r318-appearance-contract, desktop side): project colours take #rrggbb only on
// a host with `project-color-hex`; badge tints take the shared colour picker with `agent-badge-tint-hex`, else the five
// names; the project icon picker offers the folders' icon set (r317 takes every id) and old ids keep drawing; 新建智能体
// has 跟随 Profile with `human-agent-avatar-mode` (POST body: test/humanAgentAvatarMode.test.ts).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
import { BadgeTintPicker } from "../src/renderer/src/components/BadgeTintPicker";
import { ProjectColorPicker } from "../src/renderer/src/components/ProjectColorPicker";
import { badgeColor, badgeDraft } from "../src/renderer/src/lib/sessionBadge";
import { cleanProjectIcon, projectIconGroups, projectLucideIcon, PROJECT_LUCIDE_ICONS } from "../src/renderer/src/lib/projectIcons";
import { MARK_ICON_IDS } from "../src/shared/markIcons";
import { SHARED_COLORS } from "../src/renderer/src/lib/colorRange";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));
const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");

describe("project-color-hex", () => {
  it("without it: the six names only, a colour set elsewhere stays shown, the reason in (i)", () => {
    const change = vi.fn();
    act(() => root.render(<ProjectColorPicker hex={false} value="#123ABC" onChange={change} />));
    expect(host.querySelector("[data-color-choices]")).toBeNull();
    expect(host.querySelectorAll("[data-project-named-color]")).toHaveLength(6);
    expect(host.querySelector<HTMLElement>("[data-project-current-color]")!.dataset.projectCurrentColor).toBe("#123ABC");
    act(() => host.querySelector<HTMLButtonElement>('[data-project-named-color="green"]')!.click());
    expect(change).toHaveBeenCalledWith("green");
  });
  it("with it: the six names, then the shared swatches and a custom colour", () => {
    act(() => root.render(<ProjectColorPicker hex value="cyan" onChange={() => {}} />));
    expect(host.querySelector("[data-color-choices] [data-color-well]")).not.toBeNull();
    expect(host.querySelectorAll("[data-color-swatch]").length).toBe(SHARED_COLORS.length - 6);
  });
  it("every entry passes the host's capability (projects 新建 / 设置, the icon popover, 新建智能体「新项目」)", () => {
    for (const file of ["modules/projects/ProjectsPage.tsx", "modules/agent-config/NewAgentPage.tsx"]) {
      const text = src(file);
      for (const m of text.matchAll(/<ProjectColorPicker [^>]*>/g)) expect(m[0], file).toContain("hex={features.has(PROJECT_COLOR_HEX_FEATURE)}");
      for (const m of text.matchAll(/<ProjectIconPicker [^>]*>/g)) expect(m[0], file).toContain("colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)}");
    }
    expect(src("components/ProjectIconPicker.tsx")).toContain("<ProjectColorPicker value={color} onChange={onColor} hex={colorHex}");
    for (const m of [zhCN, en, zhHantCN] as Record<string, string>[]) expect(m["projects.color.namedOnly"]).toBeTruthy();
  });
});

describe("agent-badge-tint-hex", () => {
  it("a hex tint draws as itself; names as before", () => {
    expect(badgeColor("#0d9488")).toBe("#0d9488");
    expect(badgeColor("pink")).toBe("magenta");
    expect(badgeColor(undefined)).toBe("blue");
    expect(badgeDraft("AB", "#0d9488", { text: "AB", tint: "pink" })).toEqual({ text: "AB", tint: "#0d9488" });
  });
  it("with it: the shared picker, lowercase #rrggbb; a named tint shows as its colour", () => {
    const change = vi.fn();
    act(() => root.render(<BadgeTintPicker hex value="violet" onChange={change} />));
    expect(host.querySelector("[role=radiogroup]")).toBeNull();
    expect(host.querySelector('[data-color-swatch="#8b5cf6"]')!.getAttribute("aria-pressed")).toBe("true");
    act(() => host.querySelector<HTMLButtonElement>('[data-color-swatch="#0d9488"]')!.click());
    expect(change).toHaveBeenLastCalledWith("#0d9488");
    const hex = host.querySelector<HTMLInputElement>("[data-color-hex]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hex, "#ABCDEF");
      hex.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(change).toHaveBeenLastCalledWith("#abcdef");
  });
  it("without it: the five names; a hex tint set elsewhere checks none and the first stays reachable", () => {
    act(() => root.render(<BadgeTintPicker value="#0d9488" onChange={() => {}} />));
    const radios = [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")];
    expect(radios).toHaveLength(5);
    expect(radios.every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  });
  it("编辑信息 and the Dock tray pass the capability", () => {
    expect(src("lib/menus.tsx")).toContain("badgeTintHex: features.has(BADGE_TINT_HEX_FEATURE)");
    // 编辑信息 (owner 2026-12-18): the hex range sits behind one swatch, which opens the shared picker.
    expect(src("components/AgentInfoDialog.tsx")).toContain("options.badgeTintHex ? <ColorPopover color={projectColor(badgeColor(badgeTint))}");
    expect(src("components/AgentInfoDialog.tsx")).toContain("<BadgeTintPicker hex value={badgeTint}");
    expect(src("modules/home/Dock.tsx")).toContain("tintHex={features.has(BADGE_TINT_HEX_FEATURE)}");
  });
});

describe("project icons: the folders' set", () => {
  it("every group id and every first-30 id draws and is kept", () => {
    for (const id of [...MARK_ICON_IDS, ...PROJECT_LUCIDE_ICONS.map((i) => i.id)]) {
      expect(projectLucideIcon(id), id).not.toBeNull();
      expect(cleanProjectIcon({ kind: "icon", value: id }), id).toEqual({ kind: "icon", value: id });
      expect(id).toMatch(/^[a-z0-9-]{1,32}$/); // cutex project-icon's check (r317).
    }
    expect(cleanProjectIcon({ kind: "icon", value: "not-an-icon" })).toBeNull();
  });
  it("the tab lists the groups; an old id they lack comes first; Chinese keywords still find the old icons", () => {
    const name = (g: string) => g;
    const all = projectIconGroups(null, "", name);
    expect([...new Set(all.flatMap((g) => g.icons.map((i) => i.id)))]).toEqual([...MARK_ICON_IDS]);
    expect(projectIconGroups("coin", "", name)[0]).toMatchObject({ id: "current", icons: [{ id: "coin" }] });
    expect(projectIconGroups("rocket", "", name)[0]!.id).not.toBe("current");
    expect(projectIconGroups(null, "终端", name).flatMap((g) => g.icons.map((i) => i.id))).toContain("terminal");
    expect(projectIconGroups(null, "rocket", name).flatMap((g) => g.icons.map((i) => i.id))).toContain("rocket");
  });
});

describe("human-agent-avatar-mode", () => {
  it("the avatar picker offers 跟随 Profile only when given; picking it clears the face", () => {
    const text = src("components/AgentAvatarPicker.tsx");
    expect(text).toContain("{follow && <button");
    expect(text).toContain("onClick={() => { onChange(null); follow.onChange(true); }}");
  });
});
