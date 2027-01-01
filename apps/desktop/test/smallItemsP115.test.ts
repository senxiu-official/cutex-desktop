// @vitest-environment jsdom
// UI audit P1-15 (shell F / K, modules M-H): small items, each held where it was fixed.
// - key caps are the shared Kbd; the title bar's host menu draws hosts with HostPicker's HostFace and a btn 连接;
// - ⌘K's chosen scope is the quiet selected fill; the usage figures sit on the type scale, the legend answers focus,
//   its hints are app tips; the project pin is the project's ProjectBadge; the bubble previews share one page colour;
// - worktree object ids sit behind an ⓘ; the copy uses the glossary's words.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ICONS } from "@cutex-desktop/ui-icons";
import { PREVIEW_PAGE } from "../src/renderer/src/modules/chat-bubbles/skin";
import { projectPinScale } from "../src/renderer/src/modules/project-view/pin";
import { PROJECT_BADGE_SIZES, projectBadgeWidth } from "../src/renderer/src/lib/projectBadgeSize";

const src = (path: string) => readFileSync(resolve(__dirname, "../src/renderer/src", path), "utf8");

describe("UI audit P1-15", () => {
  it("shortcut lists use the shared Kbd, not their own <kbd>", () => {
    for (const file of ["components/settings/AppSettings.tsx", "components/settings/KeybindingsSection.tsx"]) {
      expect(src(file), file).not.toMatch(/<kbd\b/);
      expect(src(file), file).toMatch(/<Kbd (key=\{k\} )?tone="key">/);
    }
  });

  it("the title bar's host menu draws a host as HostPicker does, with a btn 连接 and tier sizes", () => {
    const switcher = src("components/HostSwitcher.tsx");
    expect(switcher).toMatch(/<HostFace host=\{h\} grow tip=\{hostTip\(h\)\}>/);
    expect(switcher).toMatch(/className=\{`\$\{btn\(\{ variant: "ghost", size: "sm" \}\)\} shrink-0`\}\s*>\s*\{t\("host\.connect"\)\}/);
    expect(switcher).not.toMatch(/HostPlatformIcon[^>]*size=\{1[13]\}/);
    expect(src("components/HostPicker.tsx")).toMatch(/export function HostFace\(/);
  });

  it("the identity menu's language row uses the vocabulary", () => {
    expect(ICONS.language).toBeTruthy();
    expect(src("components/IdentityMenu.tsx")).not.toMatch(/from "lucide-react"/);
  });

  it("⌘K's chosen scope is the selected fill, not an inverted solid chip", () => {
    const palette = src("modules/quick-switch/Palette.tsx");
    expect(palette).toMatch(/s === scope \? "border-transparent bg-selected/);
    expect(palette).not.toMatch(/bg-foreground text-background/);
  });

  it("usage: figures on the type scale, a legend that answers focus, hints as app tips", () => {
    const usage = src("modules/usage/UsagePage.tsx");
    expect(usage).toMatch(/className="text-display whitespace-nowrap tabular-nums" data-usage-stat-value=""/);
    expect(usage).not.toMatch(/text-lg font-semibold whitespace-nowrap tabular-nums/);
    expect(usage).toMatch(/onFocus=\{\(\) => onFocus\(s\)\} onBlur=\{\(\) => onFocus\(null\)\}/);
    expect(usage).toMatch(/<InfoMark text=\{item\.hint\} \/>/);
    // What is left as `title` is component props (Section, HostPicker, RemoveButton), not a native tooltip.
    for (const line of usage.split("\n").filter((l) => / title=\{/.test(l))) expect(line).toMatch(/<(Section|HostPicker|RemoveButton)\b/);
  });

  it("the project pin is the project's ProjectBadge, not a second drawing", () => {
    const pin = src("modules/project-view/pin.tsx");
    expect(pin).toMatch(/<ProjectBadge icon=\{icon\} badge=\{badge\} color=\{color\} size="lg" fit \/>/);
    expect(pin).not.toMatch(/linear-gradient|shadow-\[/);
  });

  // Review P1-15 r1 P2: a wide text badge scaled by its height overflowed the square (49.45 px in a 32 px dock slot) and
  // took the next pin's clicks. Scaled by its larger side, every kind stays inside the pin.
  it.each([32, 44])("a %i px pin holds its badge inside the square: letters, CJK, emoji alike", (size) => {
    const kinds = [
      { icon: null, badge: "P" },
      { icon: null, badge: "MAST" },
      { icon: { kind: "text", value: "测试" }, badge: "测" },
      { icon: { kind: "emoji", value: "🧪" }, badge: "E" },
    ];
    for (const { icon, badge } of kinds) {
      const scale = projectPinScale(icon as never, badge, size);
      const width = projectBadgeWidth(icon as never, badge, "lg", true) * scale;
      const height = PROJECT_BADGE_SIZES.lg.box * scale;
      expect(width, badge).toBeLessThanOrEqual(size + 1e-9);
      expect(height, badge).toBeLessThanOrEqual(size + 1e-9);
    }
  });

  it("the bubble previews take the page colour from one place", () => {
    expect(PREVIEW_PAGE.dark.bg).toBe("#161616");
    for (const file of ["modules/chat-bubbles/Cards.tsx", "modules/chat-bubbles/Colors.tsx"]) {
      expect(src(file), file).not.toMatch(/#161616|bg-\[#ffffff\]/i);
      expect(src(file), file).toContain("PREVIEW_PAGE[");
    }
  });

  it("worktree object ids sit behind the row's ⓘ", () => {
    const rows = src("modules/projects/MemberWorktrees.tsx");
    expect(rows).toMatch(/<InfoMark text=\{ids\} \/>/);
    expect(rows).not.toMatch(/^\s*`HEAD \$\{/m);
  });
});
