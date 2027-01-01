// @vitest-environment jsdom
// 编辑信息's 头像方式 in one row (owner 2026-12-18; docs/ui/choice-controls §4): Segmented `fit` keeps every choice on one
// row — the words when they fit, otherwise each choice's icon alone with its words as the tip and accessible name.
// Never wraps or scrolls. jsdom has no layout: the room and the words' width are stubbed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Segmented } from "../src/renderer/src/components/settings/Form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let room = 0;
const WORDS = 360;
const saved = { client: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth"), scroll: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth") };
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get(this: HTMLElement) { return this.getAttribute("role") === "radiogroup" ? room : 0; } });
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get(this: HTMLElement) { return this.hasAttribute("data-segmented-probe") ? WORDS : 0; } });
});
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  if (saved.client) Object.defineProperty(HTMLElement.prototype, "clientWidth", saved.client);
  if (saved.scroll) Object.defineProperty(HTMLElement.prototype, "scrollWidth", saved.scroll);
});

const KINDS = ["inherit", "default", "emoji", "color", "picture", "portrait"] as const;
function mount(width: number) {
  room = width;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(h(Segmented<(typeof KINDS)[number]>, {
    fit: true, label: "头像方式", value: "emoji", onChange: () => {},
    options: KINDS.map((k) => ({ value: k, label: `label-${k}`, compactIcon: h("svg", { "data-icon": k }) })),
  })));
  return host.querySelector<HTMLElement>("[role=radiogroup]")!;
}

describe("Segmented fit", () => {
  it("room for the words: one row of words, each choice growing from its own width", () => {
    const group = mount(480);
    expect(group.dataset.segmentedCompact).toBe("false");
    const radios = [...group.querySelectorAll<HTMLButtonElement>("[role=radio]")];
    expect(radios.map((r) => r.textContent)).toEqual(KINDS.map((k) => `label-${k}`));
    expect(radios.every((r) => r.className.includes("flex-auto") && !r.getAttribute("aria-label"))).toBe(true);
    expect(group.className).not.toMatch(/flex-wrap|overflow-x/);
    // No sideways overflow from the unseen copy (review 73cbed130): it sits in a clipped box inside the row.
    const box = group.querySelector<HTMLElement>("[data-segmented-probe-box]")!;
    expect(box.className.split(" ")).toEqual(expect.arrayContaining(["absolute", "inset-0", "overflow-hidden"]));
    expect(box.contains(group.querySelector("[data-segmented-probe]"))).toBe(true);
    expect(group.className.split(" ")).toContain("relative");
  });
  it("too narrow (a narrow pane, English): icons alone, the words as tip and name; still one row", () => {
    const group = mount(240);
    expect(group.dataset.segmentedCompact).toBe("true");
    const radios = [...group.querySelectorAll<HTMLButtonElement>("[role=radio]")];
    expect(radios.map((r) => r.querySelector("[data-icon]")?.getAttribute("data-icon"))).toEqual([...KINDS]);
    expect(radios.map((r) => r.textContent)).toEqual(KINDS.map(() => ""));
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(KINDS.map((k) => `label-${k}`));
    expect(radios.map((r) => r.dataset.tip)).toEqual(KINDS.map((k) => `label-${k}`));
    expect(radios.find((r) => r.getAttribute("aria-checked") === "true")?.getAttribute("aria-label")).toBe("label-emoji");
    expect(group.className).not.toMatch(/flex-wrap|overflow-x/);
  });
});

it("编辑信息 uses it for 头像方式, an icon for every kind (no wrap)", () => {
  const dialog = readFileSync(join(process.cwd(), "src/renderer/src/components/AgentInfoDialog.tsx"), "utf8");
  expect(dialog).toMatch(/<Segmented<Kind>\s+fit\s+label=\{t\("info\.avatar"\)\}/);
  expect(dialog).not.toMatch(/<Segmented<Kind>\s+wrap/);
  // The owner's short words in the row, the full sentence as each one's tip.
  expect(dialog).toMatch(/label: t\(KIND_LABEL\[k\]\), title: KIND_TITLE\[k\] && t\(KIND_TITLE\[k\]\), compactIcon: <Icon name=\{KIND_ICON\[k\]\} \/>/);
  expect(dialog).toMatch(/const KIND_ICON: Record<Kind, IconName> = \{ inherit: "profile", default: "avatarStyle", emoji: "avatar", color: "color", picture: "image", portrait: "avatarPortrait" \}/);
});
