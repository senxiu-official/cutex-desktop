// @vitest-environment jsdom
// UI audit P0-3 + D6 (owner 2026-12-18; docs/ui/menu.md §6): one menu row (13 px, 8 px corners) and one set of parts
// around it — separator, section title, float head, key cap — instead of seven hand-written copies; greyed menu items
// say why in their ⓘ; the frame's notes use InfoMark, not the settings InfoTip.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { MENU_ROW, menuRow } from "../src/renderer/src/lib/menuRow";
import { FloatHead, Kbd, MenuSection, MenuSeparator } from "../src/renderer/src/components/MenuParts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => readFileSync(join(process.cwd(), "src/renderer/src", p), "utf8");

describe("the menu row (D6)", () => {
  it("13 px text, 8 px corners, the 10 × 6 padding; active, hover and block variants", () => {
    for (const c of ["text-ui", "rounded-ctl", "px-2.5", "py-1.5", "disabled:opacity-40"]) expect(MENU_ROW).toContain(c);
    expect(MENU_ROW).not.toMatch(/\btext-sm\b|\brounded-(?:lg|xl)\b/);
    expect(menuRow({ active: true })).toContain("bg-surface-2");
    expect(menuRow({ hover: true })).toContain("hover:bg-surface-2");
    expect(menuRow({ block: true }).split(" ")).toContain("block");
    expect(menuRow({ block: true }).split(" ")).not.toContain("flex");
  });

  // The seven copies the audit found (X3) now use it: no hand-written row, separator or section left in them.
  const MENUS = ["components/Overlays.tsx", "components/Menu.tsx", "components/PickerMenu.tsx", "components/HostSwitcher.tsx", "components/HostPicker.tsx", "components/SearchablePicker.tsx", "modules/status-capsule/StatusCapsule.tsx"];
  it.each(MENUS)("%s draws its rows with menuRow / MENU_ROW", (p) => {
    const s = src(p);
    expect(s).toMatch(/\bmenuRow\(|\bMENU_ROW\b/);
    expect(s).not.toMatch(/rounded-(?:lg|md|xl) px-2(?:\.5)? (?:py-1\.5|text-left)/);
    expect(s).not.toMatch(/"my-1 border-t border-border"|"mx-2 my-1 h-px bg-border"/);
  });
  it("menu panels are 13 px", () => {
    expect(src("components/Overlays.tsx")).toMatch(/role="menu"[\s\S]{0,80}?className="float fixed z-\[160\] min-w-48 p-1 text-ui"/);
    expect(src("components/MenuFlyout.tsx")).toMatch(/overflow-y-auto p-1 text-ui /);
  });
});

describe("the parts", () => {
  const draw = (node: ReturnType<typeof h>) => {
    const div = document.body.appendChild(document.createElement("div"));
    const root = createRoot(div);
    act(() => root.render(node));
    return { div, done: () => { act(() => root.unmount()); div.remove(); } };
  };
  it("separator, section, float head (12 × 10, small grey title, count, one action right), key caps", () => {
    const { div, done } = draw(h("div", null,
      h(MenuSeparator), h(MenuSection, { children: "Hosts" }),
      h(FloatHead, { title: "Needs you", count: h("b", { "data-n": "" }, "3"), right: h("button", null, "Settings") }),
      h(Kbd, { children: "Esc" }), h(Kbd, { tone: "key", children: "Ctrl" })));
    expect(div.querySelector("[role=separator]")!.className).toContain("h-px");
    expect(div.querySelector("[data-menu-section]")!.className).toContain("text-subtle");
    const head = div.querySelector<HTMLElement>("[data-float-head]")!;
    expect(head.className).toContain("px-3");
    expect(head.className).toContain("py-2.5");
    expect(head.querySelector("[data-float-head-title]")!.className).toMatch(/text-meta.*text-subtle/);
    expect(head.querySelector("[data-n]")).not.toBeNull();
    expect(head.lastElementChild!.className).toContain("ml-auto");
    const [hint, key] = [...div.querySelectorAll("kbd")];
    expect(hint!.className).toContain("font-mono");
    expect(hint!.className).toContain("text-subtle");
    expect(key!.className).toContain("bg-surface-2");
    done();
  });
  it("the tray's 需要你 and 后台操作 panels use FloatHead; the title bar and ⌘K use Kbd", () => {
    expect(src("components/NeedsYou.tsx")).toMatch(/<FloatHead title=\{label\}/);
    expect(src("components/BackgroundOperations.tsx")).toMatch(/<FloatHead title=\{t\("operations\.title"\)\}/);
    expect(src("components/TitleBar.tsx")).not.toMatch(/<kbd /);
    expect(src("modules/quick-switch/Palette.tsx")).not.toMatch(/function Kbd/);
  });
});

// 040 §2 (owner 2026-11-05): a greyed menu item says why, as its ⓘ. The audit found these only greyed.
describe("greyed menu items say why", () => {
  const entry = (file: string, label: string) => {
    const s = src(file);
    const at = s.indexOf(label);
    expect(at, label).toBeGreaterThan(-1);
    return s.slice(at, s.indexOf("onSelect", at));
  };
  it.each([
    ["lib/shelfMenus.tsx", `translate("shelf.page.splitOut"`],
    ["lib/shelfMenus.tsx", `translate("shelf.page.mergeUp")`],
    ["lib/sideMenus.tsx", `{ label: translate("side.moveToPage")`],
    ["lib/sideMenus.tsx", `{ label: translate("pane.moveToOtherPage")`],
    ["lib/shelfMenus.tsx", `label: pageLabel(target)`],
    ["lib/menus.tsx", `label: t("menu.archive"), icon: <Icon name="archive" />, danger: true, armed:`],
  ])("%s %s", (file, label) => {
    const e = entry(file, label);
    expect(e).toMatch(/disabled:/);
    expect(e).toMatch(/info:/);
  });
  it("a full page in 移到另一页 says it is full; 上移 uses the 上移 icon", () => {
    expect(src("lib/sideMenus.tsx")).toMatch(/disabled: full\(p\), info: full\(p\) \? translate\("shelf\.dnd\.mergeFull"\)/);
    expect(src("lib/shelfMenus.tsx")).toMatch(/shelf\.page\.moveUp"\), icon: <Icon name="moveUp" \/>/);
  });
  it("the identity menu's 待确认 note is the row's ⓘ, not a native title", () => {
    const s = src("components/IdentityMenu.tsx");
    expect(s).toMatch(/info: identity\.role === "pending" \? t\("identity\.pendingHint"\)/);
    expect(s).not.toMatch(/title=\{identity\.role === "pending"/);
  });
});

it("frame notes use InfoMark: the dialog checkbox note and 管理服务's column heads", () => {
  for (const p of ["components/Overlays.tsx", "modules/services/ServicesPage.tsx"]) {
    expect(src(p)).not.toMatch(/<InfoTip\b/);
    expect(src(p)).toMatch(/<InfoMark /);
  }
});

// Review P0-3 P2: the shared row had outline-none and no focus look, so a Tab through ⋯ / picker menus (which do not
// track their cursor) showed nothing. menuRow() rows highlight on keyboard focus; MENU_ROW itself stays without one
// (the context menu draws its own, and its armed row keeps the danger face).
it("menuRow rows show keyboard focus as the row highlight; the bare MENU_ROW leaves focus to its menu", () => {
  for (const opts of [{}, { hover: true }, { active: true }, { block: true }, { press: false }]) expect(menuRow(opts).split(" ")).toContain("focus-visible:bg-surface-2");
  expect(MENU_ROW).not.toContain("focus-visible:bg-surface-2");
  expect(src("components/Overlays.tsx")).toMatch(/press focus:bg-surface-2/);
});
