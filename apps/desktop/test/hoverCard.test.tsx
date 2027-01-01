// @vitest-environment jsdom
// Row hover cards (owner 2026-12-02): a delegation row showed the whole brief in an OS tooltip (native `title`). Now the
// row opens the app's float after the tooltip delay — who · state, the title, the brief's first lines, 展开全部 — and the
// timeline rows that carried long text in `title` (delegation, task, assignment delivery) no longer do.
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (orig) => ({ ...(await orig<object>()), useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { briefPreview, PREVIEW_CHARS, PREVIEW_LINES } from "../src/renderer/src/lib/briefPreview";
import { useHoverCard } from "../src/renderer/src/lib/hoverCard";
import { HoverPreview, HoverText } from "../src/renderer/src/components/HoverCard";
import { TIP_DELAY } from "../src/renderer/src/lib/tips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("briefPreview", () => {
  it("keeps short text, drops fences and heading marks, folds blank runs", () => {
    expect(briefPreview(null)).toEqual({ text: "", cut: false });
    expect(briefPreview("## Goal\n\n\n\nFix it\n```ts\nx\n```")).toEqual({ text: "Goal\n\nFix it\nx", cut: false });
  });
  it("raw (a command) keeps fences, marks and blank lines, cut by lines", () => {
    expect(briefPreview("# x\n\n\n```\ny", { raw: true })).toEqual({ text: "# x\n\n\n```\ny", cut: false });
    const cmd = briefPreview(Array.from({ length: 12 }, (_, i) => `echo ${i}`).join("\n"), { raw: true });
    expect(cmd.cut).toBe(true);
    expect(cmd.text.split("\n")).toHaveLength(PREVIEW_LINES);
  });
  it("cuts by lines and by characters, with an ellipsis", () => {
    const many = Array.from({ length: PREVIEW_LINES + 3 }, (_, i) => `line ${i}`).join("\n");
    const lines = briefPreview(many);
    expect(lines.cut).toBe(true);
    expect(lines.text.split("\n")).toHaveLength(PREVIEW_LINES);
    expect(lines.text.endsWith("…")).toBe(true);
    const long = briefPreview("字".repeat(PREVIEW_CHARS + 50));
    expect(long.cut).toBe(true);
    expect([...long.text]).toHaveLength(PREVIEW_CHARS + 1);
  });
});

describe("the hover card", () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });
  function Row({ brief }: { brief: string }) {
    const [open, setOpen] = useState(false);
    const [anchor, card] = useHoverCard((close) => h(HoverPreview, { head: h("span", null, "notify-ui"), title: "Fix the hover", text: brief, onOpen: () => { close(); setOpen(true); } }), { disabled: open });
    return h("div", null, h("button", { ...anchor, "data-row": "", title: undefined }, "委托 · notify-ui"), open && h("div", { "data-open": "" }, brief), card);
  }
  const card = () => document.querySelector<HTMLElement>("[data-hover-card]");
  it("opens after the tooltip delay with who, title and the brief's first lines; 展开全部 opens the row and closes it", () => {
    const brief = Array.from({ length: 20 }, (_, i) => `step ${i}`).join("\n");
    act(() => root.render(h(Row, { brief })));
    const row = host.querySelector<HTMLElement>("[data-row]")!;
    expect(row.hasAttribute("title")).toBe(false);
    act(() => row.dispatchEvent(new PointerEvent("pointerenter")));
    // React listens for pointerenter through pointerover on the root.
    act(() => row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    expect(card()).toBeNull();
    act(() => void vi.advanceTimersByTime(TIP_DELAY));
    expect(card()).not.toBeNull();
    expect(card()!.className).toContain("float");
    expect(card()!.textContent).toContain("notify-ui");
    expect(card()!.querySelector("[data-hover-preview-title]")!.textContent).toBe("Fix the hover");
    const text = card()!.querySelector("[data-hover-preview-text]")!.textContent!;
    expect(text).toContain("step 0");
    expect(text).not.toContain("step 19");
    const open = card()!.querySelector<HTMLButtonElement>("[data-hover-preview-open]")!;
    expect(open.textContent).toBe("delegation.hover.showAll");
    act(() => open.click());
    expect(card()).toBeNull();
    expect(host.querySelector("[data-open]")!.textContent).toContain("step 19");
  });
  const hoverOver = (el: Element) => {
    act(() => el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    act(() => void vi.advanceTimersByTime(TIP_DELAY));
  };
  it("a line that shows its whole text opens no card; a cut one does, in monospace for a command", () => {
    act(() => root.render(h("div", null,
      h(HoverText, { text: "ls -la", "data-same": "" }, "ls -la"),
      h(HoverText, { text: "cargo test --workspace\n--all-features", mono: true, as: "code", "data-cut": "" }, "cargo test…"))));
    const same = host.querySelector<HTMLElement>("[data-same]")!;
    expect(same.hasAttribute("title")).toBe(false);
    hoverOver(same);
    expect(card()).toBeNull();
    const cut = host.querySelector<HTMLElement>("[data-cut]")!;
    expect(cut.tagName).toBe("CODE");
    hoverOver(cut);
    const text = card()!.querySelector<HTMLElement>("[data-hover-preview-text]")!;
    expect(text.className).toContain("font-mono");
    expect(text.textContent).toBe("cargo test --workspace\n--all-features");
    expect(card()!.querySelector("[data-hover-preview-open]")).toBeNull();
  });
  it("a click inside a card anchored in a row's button does not toggle the row", () => {
    const onRow = vi.fn();
    act(() => root.render(h("button", { onClick: onRow }, h(HoverText, { text: "a long subject", "data-in": "" }, "a long…"))));
    hoverOver(host.querySelector("[data-in]")!);
    act(() => card()!.querySelector<HTMLElement>("[data-hover-preview-text]")!.click());
    expect(onRow).not.toHaveBeenCalled();
  });
  it("Esc closes it", () => {
    act(() => root.render(h(Row, { brief: "short" })));
    const row = host.querySelector<HTMLElement>("[data-row]")!;
    act(() => row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    act(() => void vi.advanceTimersByTime(TIP_DELAY));
    expect(card()!.querySelector("[data-hover-preview-open]")!.textContent).toBe("delegation.hover.open");
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(card()).toBeNull();
  });
});

describe("timeline rows carry no long text in a native title", () => {
  const src = (p: string) => readFileSync(resolve(__dirname, "../src/renderer/src", p), "utf8");
  it("delegation card, task rows and assignment deliveries use the hover card", () => {
    const card = src("components/DelegationCard.tsx");
    expect(card).toContain("useHoverCard(");
    expect(card).not.toMatch(/<span[^>]*title=\{title\}/);
    const rows = src("components/TaskRows.tsx");
    expect(rows).not.toMatch(/title=\{(tooltip|body)\}/);
    expect(rows.match(/useHoverCard\(/g)).toHaveLength(2);
  });
  it("turn activity preview, input ledger, tool command detail and interaction subject use it too", () => {
    const tl = src("components/Timeline.tsx");
    expect(tl).not.toMatch(/title=\{preview\}|title=\{record\.preview \?\?/);
    expect(tl.match(/<HoverText /g)).toHaveLength(3);
    const tool = src("components/PlainToolRow.tsx");
    expect(tool).not.toMatch(/title=\{detail\}/);
    expect(tool).toContain('<HoverText as={prose ? "span" : "code"} mono={!prose}');
    expect(tool).toContain('prose ? "font-sans" : "font-mono"');
    expect(src("components/InteractionRow.tsx")).not.toMatch(/title=\{subject\}/);
  });
});
