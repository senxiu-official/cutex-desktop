// @vitest-environment jsdom
// UI audit P1-9 (tags, dropdowns, segmented, single-choice cards): the shared single-choice card (components/ChoiceCard)
// and the toolbar-size Select, and the places that used to draw their own (docs/ui/choice-controls.md, identity.md §2).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChoiceCard, ChoiceGroup } from "../src/renderer/src/components/ChoiceCard";
import { Select } from "../src/renderer/src/components/settings/Form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = (p: string) => readFileSync(join(process.cwd(), "src/renderer/src", p), "utf8");

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});

const cards = () => [...el.querySelectorAll<HTMLButtonElement>("[role=radio]")];
const key = (target: HTMLElement, k: string) => act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

function Group({ blocked, onBlocked }: { blocked?: string; onBlocked?: () => void }) {
  const [v, setV] = useState("a");
  return (
    <ChoiceGroup label="Pick" data-group={v}>
      {["a", "b", "c"].map((id) => (
        <ChoiceCard key={id} checked={v === id} label={id.toUpperCase()} hint={`hint ${id}`} reason={id === blocked ? "Not here: add one first" : null} onBlocked={onBlocked} data-id={id} onClick={() => setV(id)}
          detail={id === "a" ? <p data-a-detail="">next steps</p> : undefined} />
      ))}
    </ChoiceGroup>
  );
}

describe("ChoiceCard / ChoiceGroup", () => {
  it("is a radiogroup of radios with the label as name; the chosen one on the accent face, its detail framed with it", () => {
    act(() => root.render(h(Group)));
    const group = el.querySelector("[role=radiogroup]")!;
    expect(group.getAttribute("aria-label")).toBe("Pick");
    expect(cards().map((c) => [c.getAttribute("data-id"), c.getAttribute("aria-checked")])).toEqual([["a", "true"], ["b", "false"], ["c", "false"]]);
    expect(el.querySelector("[data-choice-frame] [data-id=a]")).not.toBeNull();
    expect(el.querySelector("[data-choice-frame]")!.className).toContain("border-accent");
    expect(el.querySelector("[data-a-detail]")).not.toBeNull();
    // Not chosen: plain card, no frame, no detail.
    expect(cards()[1]!.className).toContain("border-border");
    expect(cards()[1]!.className).not.toContain("bg-accent-soft");
    act(() => cards()[1]!.click());
    expect(el.querySelector("[data-a-detail]")).toBeNull();
    expect(el.querySelector("[data-choice-frame]")).toBeNull();
    expect(cards()[1]!.className).toContain("bg-accent-soft");
  });

  it("arrow keys move to and pick the next usable card, skipping a blocked one; Home / End", () => {
    act(() => root.render(h(Group, { blocked: "b" })));
    cards()[0]!.focus();
    // Every key from where the focus really is; focus and the chosen card agree after each (review P1-9 P2-3: a card that
    // opens its detail must keep the focus, or the next key goes nowhere).
    const press = (k: string, id: string) => {
      key(document.activeElement as HTMLElement, k);
      expect(document.activeElement?.getAttribute("data-id"), k).toBe(id);
      expect(el.querySelector("[aria-checked=true]")?.getAttribute("data-id"), k).toBe(id);
    };
    press("ArrowRight", "c");
    press("ArrowLeft", "a");
    press("End", "c");
    press("Home", "a");
    press("ArrowDown", "c");
  });

  it("every card opens its detail: consecutive ↓ keep the focus and walk the list", () => {
    function All() {
      const [v, setV] = useState("a");
      return (
        <ChoiceGroup label="All">
          {["a", "b", "c"].map((id) => <ChoiceCard key={id} checked={v === id} label={id} data-id={id} onClick={() => setV(id)} detail={<p>{id} next</p>} />)}
        </ChoiceGroup>
      );
    }
    act(() => root.render(<All />));
    cards()[0]!.focus();
    for (const id of ["b", "c", "a"]) {
      key(document.activeElement as HTMLElement, "ArrowDown");
      expect(document.activeElement?.getAttribute("data-id")).toBe(id);
      expect(el.querySelector("[aria-checked=true]")?.getAttribute("data-id")).toBe(id);
    }
  });

  it("a blocked card says why and a press leads to the fix instead of picking it", () => {
    const onBlocked = vi.fn();
    act(() => root.render(h(Group, { blocked: "b", onBlocked })));
    const b = cards()[1]!;
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("data-tip")).toBe("Not here: add one first");
    act(() => b.click());
    expect(b.getAttribute("aria-checked")).toBe("false");
    expect(onBlocked).toHaveBeenCalledOnce();
  });
});

describe("Select", () => {
  it("toolbar size and data attributes pass to the native select", () => {
    const onChange = vi.fn();
    act(() => root.render(h(Select, { size: "sm", width: "w-auto", label: "Kind", value: "all", onChange, "data-search-filter": "kind", options: [{ value: "all", label: "All" }, { value: "x", label: "X" }] })));
    const select = el.querySelector("select")!;
    expect(select.getAttribute("data-search-filter")).toBe("kind");
    expect(select.getAttribute("aria-label")).toBe("Kind");
    expect(select.className).toContain("h-7");
    expect(select.className).toContain("text-caption");
    expect(select.className).not.toContain("text-ui");
  });
});

describe("the places that drew their own (P1-9)", () => {
  it("no native select or hand-drawn segmented / radio buttons left", () => {
    for (const file of [
      "modules/projects/MemberPicker.tsx",
      "components/BatchModelDialog.tsx",
      "modules/approvals/BrowserClaimPanel.tsx",
      "components/SessionSearchParts.tsx",
      "modules/session-search/SessionSearchPage.tsx",
      "modules/baidu-pan/PanPage.tsx",
      "modules/delegations/UpgradeRouting.tsx",
      "components/ProjectMemory.tsx",
    ]) expect(src(file), file).not.toMatch(/<select\b/);
    for (const file of ["modules/start/StartCard.tsx", "modules/start/SetupChoices.tsx", "modules/agent-config/ProjectKindChoice.tsx"]) {
      const text = src(file);
      expect(text, file).toMatch(/<ChoiceCard\b/);
      // The cards themselves (SetupChoices' provider chips inside a card's detail are a chip pick, not cards).
      if (!file.endsWith("SetupChoices.tsx")) expect(text, file).not.toMatch(/role="radio"/);
    }
    expect(src("modules/start/SetupChoices.tsx")).not.toMatch(/rounded-full border-2/);
    expect(src("modules/start/StartCard.tsx")).not.toMatch(/bg-ok text-white/);
    expect(src("components/LaunchPage.css")).not.toMatch(/\.launch-project-kind\s*\{/);
    expect(src("modules/projects/MemberPicker.tsx")).not.toMatch(/function Seg\b/);
  });

  it("hand-spelled chips are Tags", () => {
    for (const file of ["modules/projects/MemberWorktrees.tsx", "modules/projects/DirectorRotationDialog.tsx", "modules/session-search/SessionSearchPage.tsx", "components/SessionSearchParts.tsx", "modules/baidu-pan/PanPage.tsx", "modules/usage/UsagePage.tsx"]) {
      expect(src(file), file).toMatch(/<Tag\b/);
    }
    expect(src("modules/usage/UsagePage.tsx")).toMatch(/<Tag tone="accent"[^>]*data-usage-scope/);
  });
});

describe("HostPicker fit (review P1-9 P2-2: a narrow 百度网盘 header)", () => {
  it("the picker and its trigger may shrink to the parent, so a long host name truncates", async () => {
    const { useApp } = await import("../src/renderer/src/store");
    const { HostPicker } = await import("../src/renderer/src/components/HostPicker");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const initial = useApp.getState();
    useApp.setState({ daemon: { kind: "connected" } as never, hosts: { active: "local", scope: { kind: "all" }, hosts: [
      { id: "local", kind: "local", label: "This PC", conn: { epoch: "e1", daemon: { kind: "connected" } } },
      { id: "syd", kind: "dev-direct", label: "Workstation-Sydney-02", conn: { epoch: "e2", daemon: { kind: "connected" } } },
    ] } as never });
    try {
      act(() => root.render(<I18nProvider><HostPicker mode="picker" fit title="Host" value="syd" onChange={() => {}} /></I18nProvider>));
      const box = el.querySelector<HTMLElement>("[data-host-picker-fit]")!;
      expect(box.className).toMatch(/\bmin-w-0\b/);
      expect(box.className).toMatch(/\bmax-w-full\b/);
      const trigger = box.querySelector<HTMLElement>(":scope > button")!;
      expect(trigger.className).toMatch(/\bmin-w-0\b/);
      expect(trigger.className).not.toMatch(/\bmax-w-64\b/);
      expect(trigger.querySelector(".truncate")!.textContent).toContain("Workstation-Sydney-02");
    } finally {
      useApp.setState(initial, true);
    }
  });
});
