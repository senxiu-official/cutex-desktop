// @vitest-environment jsdom
// One colour range for every appearance picker that takes any #rrggbb (owner 2026-12-03 「项目外观、颜色等这类选择器，
// 经常在不同地方可选范围不一样」): lib/colorRange + components/ColorChoices, used by projects, users, folders / the
// 个人助理 group, Profiles (新建 and 外观) and agent avatars (新建 and 编辑信息). The list is the union of the earlier
// palettes, so no stored pick turns custom; a colour joins an avatar's face on 新建智能体 as on 编辑信息.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
import { cleanHexColor, isCustomColor, SHARED_COLOR_HEXES, SHARED_COLORS, sameHexColor } from "../src/renderer/src/lib/colorRange";
import { AVATAR_PALETTE, avatarWithColor } from "../src/renderer/src/lib/avatar";
import { FOLDER_COLORS, FOLDER_EXTRA_COLORS } from "../src/renderer/src/lib/folderLook";
import { PROJECT_PALETTE } from "../src/renderer/src/lib/projectCreate";
import { projectColor } from "../src/renderer/src/lib/sidebar";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
import { ColorChoices } from "../src/renderer/src/components/ColorChoices";
import { NameStep } from "../src/renderer/src/components/settings/newProfile/NameStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));
const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");

/** The project picker's extra swatches before 2026-12-03. */
const OLD_PROJECT_EXTRAS = ["#6E56CF", "#8B5CF6", "#F76B15", "#0D9488", "#D6409F", "#A87956", "#64748B", "#4F46E5", "#84CC16", "#E11D48", "#0EA5E9", "#FFFFFF"];

describe("the shared colour range", () => {
  it("holds every earlier palette (avatar / Profile, folder, folder extras, project extras, cutex's named project hues), once each", () => {
    expect(new Set(SHARED_COLOR_HEXES).size).toBe(SHARED_COLOR_HEXES.length);
    expect(SHARED_COLOR_HEXES.every((c) => c === cleanHexColor(c))).toBe(true);
    for (const c of [...AVATAR_PALETTE, ...FOLDER_COLORS, ...FOLDER_EXTRA_COLORS.map(([, h]) => h), ...OLD_PROJECT_EXTRAS, ...PROJECT_PALETTE.map((n) => projectColor(n))])
      expect(isCustomColor(c), c).toBe(false);
  });
  it("every swatch has a name in zh-CN, en and zh-Hant-CN", () => {
    for (const [name] of SHARED_COLORS) for (const m of [zhCN, en, zhHantCN] as Record<string, string>[]) expect(m[`section.color.${name}`], name).toBeTruthy();
  });
  it("hex helpers: #RGB widens, case is ignored, names are not hex", () => {
    expect(cleanHexColor(" #1A2 ")).toBe("#11aa22");
    expect(sameHexColor("#ABCDEF", "#abcdef")).toBe(true);
    expect(sameHexColor("cyan", "#22b8cf")).toBe(false);
    expect(isCustomColor("#123456")).toBe(true);
  });
});

describe("every hex picker uses it", () => {
  it("projects, users, folders (and the 个人助理 group), Profiles (新建 and 外观) and avatars (新建 and 编辑信息)", () => {
    for (const file of ["components/ProjectColorPicker.tsx", "modules/users/UsersPage.tsx", "components/FolderLookDialog.tsx", "components/settings/ProfileAppearance.tsx",
      "components/settings/newProfile/NameStep.tsx", "components/AgentInfoDialog.tsx", "components/AgentAvatarPicker.tsx"]) {
      const text = src(file);
      expect(text, file).toContain("<ColorChoices");
      expect(text, file).not.toMatch(/AVATAR_PALETTE\.map|PROFILE_COLORS\.map|FOLDER_EXTRA_COLORS\.map|PROJECT_EXTRA_COLORS\.map/);
    }
  });
  it("users get #rrggbb only (cutex users.rs validate_color), never a named project colour", () => {
    const text = src("modules/users/UsersPage.tsx");
    expect(text).not.toContain("ProjectColorPicker");
  });
});

describe("ColorChoices", () => {
  it("hands back lowercase #rrggbb from a swatch; a stored colour outside the range shows as the custom one", () => {
    const change = vi.fn();
    act(() => root.render(<ColorChoices value="#ABCDEF" onChange={change} />));
    expect(host.querySelectorAll("[data-color-swatch]")).toHaveLength(SHARED_COLORS.length);
    expect(host.querySelector<HTMLElement>("[data-color-custom]")!.dataset.colorCustom).toBe("#abcdef");
    act(() => host.querySelector<HTMLButtonElement>('[data-color-swatch="#0d9488"]')!.click());
    expect(change).toHaveBeenCalledWith("#0d9488", expect.anything());
  });
});

describe("新建 Profile offers what Profile → 外观 offers", () => {
  it("自动, the shared range and a custom colour", () => {
    const color = vi.fn();
    act(() => root.render(<NameStep name="" onName={() => {}} color={null} onColor={color} placeholder="" />));
    act(() => host.querySelector<HTMLButtonElement>("[data-color-popover-trigger]")!.click());
    const box = document.querySelector("[data-color-popover]")!;
    expect(box.querySelectorAll("[data-color-swatch]")).toHaveLength(SHARED_COLORS.length);
    expect(box.querySelector("[data-color-well]")).not.toBeNull();
    const hex = box.querySelector<HTMLInputElement>("[data-color-hex]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hex, "#123456");
      hex.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(color).toHaveBeenCalledWith("#123456");
  });
});

describe("an avatar's colour", () => {
  it("joins the emoji / picture on a host with agent-avatar-color (新建 as 编辑信息), else it is the avatar", () => {
    expect(avatarWithColor({ kind: "emoji", value: "🦊" }, "#7950F2", true)).toEqual({ kind: "emoji", value: "🦊", color: "#7950f2" });
    expect(avatarWithColor({ kind: "icon", value: "p1" }, "#7950f2", true)).toEqual({ kind: "icon", value: "p1", color: "#7950f2" });
    expect(avatarWithColor({ kind: "emoji", value: "🦊" }, "#7950f2", false)).toEqual({ kind: "color", value: "#7950f2" });
    expect(avatarWithColor(null, "#7950f2", true)).toEqual({ kind: "color", value: "#7950f2" });
    expect(src("modules/agent-config/NewAgentPage.tsx")).toContain("combine={features.has(AVATAR_COLOR_FEATURE)}");
  });
});

// Follow-ups (owner 2026-12-03 via the Director): one icon set for browser identities and folders; 强调色 and host
// colours on the shared picker (hosts keep leaving out cyan / blue, a custom colour may be anything); desk widget accent
// with the shared swatches.
describe("one icon set", () => {
  it("shared/markIcons is the folders' set, in order; browser identities take it plus their first-version names, all drawable and wire-valid", async () => {
    const { MARK_ICON_IDS } = await import("../src/shared/markIcons");
    const { FOLDER_ICON_GROUPS } = await import("../src/renderer/src/lib/folderIcons");
    const { BROWSER_IDENTITY_ICONS, BROWSER_IDENTITY_LEGACY_ICONS, isBrowserIdentityIcon } = await import("../src/shared/browserIdentity");
    const { browserIdentityIcon } = await import("../src/renderer/src/lib/browserIdentityLook");
    expect([...new Set(FOLDER_ICON_GROUPS.flatMap((g) => g.icons.map((i) => i.id)))]).toEqual([...MARK_ICON_IDS]);
    expect(BROWSER_IDENTITY_ICONS).toEqual([...MARK_ICON_IDS, ...BROWSER_IDENTITY_LEGACY_ICONS]);
    for (const id of ["user", "users", "house", "building", "gamepad-2", "shopping-cart", "home", "building2", "rocket"]) expect(isBrowserIdentityIcon(id), id).toBe(true);
    for (const id of BROWSER_IDENTITY_ICONS) {
      expect(browserIdentityIcon(id), id).not.toBeNull();
      expect(id, id).toMatch(/^[a-z0-9-]{1,32}$/); // browser-identity-look-v1's format check.
    }
    expect(browserIdentityIcon("not-an-icon")).toBeNull();
  });
});

describe("强调色, host colours and the desk accent use the shared picker", () => {
  it("source: AccentPicker, the host SwatchPicker and the desk AccentField draw ColorChoices; the accent's own custom button is gone", () => {
    expect(src("components/settings/AccentPicker.tsx")).toContain("<ColorChoices");
    expect(src("components/settings/AccentPicker.tsx")).not.toContain('data-accent-choice="custom"');
    expect(src("components/settings/HostGroupsSection.tsx")).toContain("hide={[...HOST_PALETTE, ...HOST_CYAN_BLUE]}");
    expect(src("modules/home/InkSettings.tsx")).toMatch(/function AccentField[\s\S]*<ColorChoices/);
  });
  it("hosts leave out the shared range's cyan and blue hues (the reason in the (i)); a custom host colour is not limited", async () => {
    const { HOST_CYAN_BLUE } = await import("../src/renderer/src/lib/colorRange");
    const { SwatchPicker } = await import("../src/renderer/src/components/settings/HostGroupsSection");
    const { HOST_PALETTE } = await import("../src/shared/hosts");
    const change = vi.fn();
    act(() => root.render(<SwatchPicker value={null} label="color" customLabel="custom" onChange={change} />));
    act(() => host.querySelector<HTMLButtonElement>("[data-color-popover-trigger]")!.click());
    const panel = document.querySelector("[data-color-popover]")!;
    const swatches = [...panel.querySelectorAll<HTMLElement>("[data-color-swatch]")].map((b) => b.dataset.colorSwatch!);
    for (const c of HOST_CYAN_BLUE) expect(swatches).not.toContain(c);
    expect(swatches.length).toBe(SHARED_COLORS.length - HOST_CYAN_BLUE.length - SHARED_COLOR_HEXES.filter((c) => (HOST_PALETTE as readonly string[]).includes(c) && !HOST_CYAN_BLUE.includes(c)).length);
    expect(panel.querySelectorAll("[data-host-default-color]")).toHaveLength(HOST_PALETTE.length);
    const hex = panel.querySelector<HTMLInputElement>("[data-color-hex]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hex, "#2563eb");
      hex.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(change).toHaveBeenCalledWith("#2563eb");
    for (const m of [zhCN, en, zhHantCN] as Record<string, string>[]) expect(m["host.colorHint"]).toBeTruthy();
  });
});
