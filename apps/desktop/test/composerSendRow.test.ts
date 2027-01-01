// 发送区 A (owner 2026-12-24) and the long-text typing study the same day (「换行和输入会闪烁，尤其是超出范围导致出现上下
// 滑条之后」). Real-browser probe (mock preview + CDP, per-frame geometry, MutationObserver on the input's style, screencast
// diff): the old fit wrote `height: auto` then `scrollHeight px` on every key — 2 style writes and a forced layout per key,
// the heaviest script while typing — and the buttons sat beside the text. These gates keep the fix:
//   1. the input is sized by the browser (`field-sizing: content`); nothing writes its height, so it never collapses first;
//   2. its width cannot change when it starts to scroll: the buttons have their own row and scrollbars take no width;
//   3. 语音 · ⌄ · ■ · ↑ (review 2026-12-24): one shape, the send menu's chevron with the send buttons, ■ and ↑ adjacent
//      (owner 2026-12-03); a press on the row's free part focuses the input.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";
import { SEND_ROW_BUTTON } from "../src/renderer/src/components/Button";
import { COMPOSER_EDITOR, COMPOSER_TEXTAREA } from "../src/renderer/src/lib/composerInput";

const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
const composer = src("components/Composer.tsx");
const STYLES = resolve(__dirname, "../src/renderer/src/styles.css");
const require = createRequire(resolve(__dirname, "../package.json"));
const css = async (classes: string[]) => {
  const { build } = await compile(readFileSync(STYLES, "utf8"), {
    base: dirname(STYLES),
    loadStylesheet: async (id: string, base: string) => {
      const path = require.resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id);
      return { path, base, content: readFileSync(path, "utf8") };
    },
  });
  return build(classes);
};

describe("the composer input grows without collapsing first", () => {
  it("is sized by the browser to its text, between one line and the cap", async () => {
    const classes = COMPOSER_TEXTAREA.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["[field-sizing:content]", "w-full", "min-h-[calc(1lh+0.5rem)]", "max-h-[min(15rem,var(--composer-input-max,15rem))]"]));
    expect(await css(["[field-sizing:content]"])).toMatch(/field-sizing:\s*content/);
    expect(composer).toContain("className={`${COMPOSER_TEXTAREA} ${TEXTAREA_PLACEHOLDER_CLASS}`}");
    expect(composer).toContain("className={COMPOSER_EDITOR}");
  });

  it("never writes the input's height (no height:auto collapse, no layout in script per key)", () => {
    expect(composer).not.toMatch(/\.style\.height\s*=/);
    expect(composer).not.toMatch(/style\.setProperty\(\s*["']height["']/);
    // The mention editor is a block as tall as its text: no fixed height either.
    expect(COMPOSER_EDITOR).not.toMatch(/(^|\s)h-/);
    expect(src("components/AgentMentionInput.tsx")).not.toMatch(/element\.current\.style\.height|root\.style\.height/);
  });

  it("follows the caret at the end only by scrolling, never by resizing", () => {
    const follow = composer.slice(composer.indexOf("const followCaret = useCallback("), composer.indexOf("useLayoutEffect(followCaret, [text, followCaret]);"));
    expect(follow).toContain("el.scrollTop = el.scrollHeight");
    expect(follow).not.toContain("style");
  });
});

describe("the text keeps its width when it starts to scroll", () => {
  it("has the whole row: the buttons are in a row of their own under it", () => {
    expect(composer).toContain('<div data-input-row="" className="relative flex flex-col gap-1">');
    const row = composer.indexOf('data-input-row=""');
    const input = composer.indexOf("data-composer-input", row);
    const buttons = composer.indexOf('data-send-row=""\n              className="flex items-center justify-end gap-1"', row);
    expect(input).toBeGreaterThan(row);
    expect(buttons).toBeGreaterThan(input);
    for (const classes of [COMPOSER_TEXTAREA, COMPOSER_EDITOR]) {
      expect(classes.split(/\s+/)).toContain("w-full");
      // flex-1 / a right inset were for sharing the row with the buttons.
      expect(classes.split(/\s+/)).not.toContain("flex-1");
      expect(classes).not.toMatch(/(^|\s)pr-/);
    }
  });

  it("scrollbars take no width: the global overlay rule stays and the composer does not opt out", () => {
    expect(readFileSync(STYLES, "utf8")).toMatch(/@layer base \{\s*\* \{\s*scrollbar-width: none;/);
    expect(composer).not.toContain("data-native-scrollbar");
    expect(COMPOSER_TEXTAREA + COMPOSER_EDITOR).not.toMatch(/scrollbar-(width|gutter)/);
  });

  it("no slot is reserved for ■ while idle (its width moved the text)", () => {
    expect(composer).not.toContain("data-stop-slot");
  });
});

describe("语音 · ■ · ↑", () => {
  it("are 28 px circles, 4 px apart", () => {
    expect(SEND_ROW_BUTTON.split(/\s+/)).toEqual(expect.arrayContaining(["size-7", "rounded-full", "shrink-0"]));
    const row = composer.slice(composer.indexOf('data-send-row=""'), composer.indexOf("<ArrowUp size={16}"));
    expect(row.match(/SEND_ROW_BUTTON/g)).toHaveLength(2);
    expect(src("components/VoiceCall.tsx")).toContain("${SEND_ROW_BUTTON} ${here ?");
  });

  it("run 语音 · ⌄ · ■ · ↑: the delegation send menu with the send buttons, ■ and ↑ adjacent", () => {
    const row = composer.slice(composer.indexOf('data-send-row=""'));
    const menu = row.indexOf('data-delegation-menu-slot=""');
    const voice = row.indexOf("<VoiceButton");
    const stop = row.indexOf('data-stop-button=""');
    const send = row.indexOf('data-send-button=""');
    expect(voice).toBeGreaterThan(0);
    expect(voice).toBeLessThan(menu);
    expect(menu).toBeLessThan(stop);
    expect(stop).toBeLessThan(send);
  });

  it("the row's free part focuses the input; the buttons keep their own presses", () => {
    const row = composer.slice(composer.indexOf('data-send-row=""'), composer.indexOf("<VoiceButton"));
    expect(row).toContain("onMouseDown={(e) => {");
    expect(row).toContain("if (e.target !== e.currentTarget || e.button !== 0) return;");
    expect(row).toContain("e.preventDefault();");
    expect(row).toContain("textarea.current?.focus();");
  });

  it("the delegation send menu sits on the row's centre line (no extra bottom margin)", () => {
    const menu = src("components/DelegationComposer.tsx");
    const body = menu.slice(menu.indexOf("export function DelegationSendMenu"));
    expect(body.slice(0, body.indexOf("<Popover"))).not.toContain("mb-0.5");
  });

  it("send is the primary button; empty it is a faint arrow, not a dark disc", () => {
    expect(composer).toContain("className={`${SEND_ROW_BUTTON} bg-accent text-on-accent hover:bg-accent/85 disabled:bg-transparent disabled:text-subtle`}");
  });
});
