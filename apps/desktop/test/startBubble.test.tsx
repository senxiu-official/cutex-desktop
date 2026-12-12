// @vitest-environment jsdom
// 开始使用's sidebar bubble and its highlight (owner 2026-12-09, modules/start/StartBubble): shown only on a device that
// started fresh, with an agent and something left; 不再显示 rings the window bar's 新建智能体 / 项目 entries (or the ⋯
// they are folded into) and only 「我知道了」 ends it — no timer, no Esc, no click elsewhere, no focus taken.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  state: {
    daemon: { kind: "connected" } as { kind: string },
    hosts: { active: "local", hosts: [] },
    sidebar: { active: [{ cutexSessionId: "a1" }], retired: [], projects: { projects: [] as unknown[] } } as { active: unknown[]; retired: unknown[]; projects: { projects: unknown[] } } | null,
    openPage: vi.fn(),
  },
}));

vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (s: typeof fx.state) => unknown) => select(fx.state), { getState: () => fx.state }),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { StartBubble } = await import("../src/renderer/src/modules/start/StartBubble");
const { getStartState, noteFreshStart, reloadStartState, reopenStartBubble } = await import("../src/renderer/src/modules/start/state");
const { getGuides, reloadGuideState } = await import("../src/renderer/src/lib/guides");

let root: Root;
let div: HTMLDivElement;
let bar: HTMLDivElement;
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

/** A window bar with the given entries, each with a size (jsdom has no layout). */
function windowBar(ids: string[]) {
  bar.replaceChildren(
    ...ids.map((id, i) => {
      const b = document.createElement("button");
      b.dataset.titlebarEntry = id;
      b.getBoundingClientRect = () => ({ left: 100 + i * 30, top: 4, width: 28, height: 28, right: 128 + i * 30, bottom: 32, x: 0, y: 0, toJSON: () => ({}) });
      return b;
    }),
  );
}

async function mount() {
  act(() => root.render(h(StartBubble)));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
}

beforeEach(() => {
  localStorage.clear();
  reloadStartState();
  reloadGuideState();
  fx.state.daemon = { kind: "connected" };
  fx.state.sidebar = { active: [{ cutexSessionId: "a1" }], retired: [], projects: { projects: [] } };
  bar = document.createElement("div");
  document.body.append(bar);
  windowBar(["agent-config.newAgent", "projects.nav", "more"]);
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  div.remove();
  bar.remove();
});

describe("开始使用 sidebar bubble", () => {
  it("not for a device that did not start fresh (people who already had agents)", async () => {
    await mount();
    expect(q("[data-start-bubble]")).toBeNull();
  });

  it("a fresh device with an agent: n/4, the next step, 新建项目 and 新建独立智能体", async () => {
    noteFreshStart();
    await mount();
    expect(q("[data-start-bubble-count]")?.textContent).toBe("start.card.progress");
    expect(q("[data-start-bubble]")?.textContent).toContain("start.bubble.next.team");
    act(() => q("[data-start-bubble-project]")!.click());
    expect(fx.state.openPage).toHaveBeenCalledWith("projects.page", { project: "__new__" });
    act(() => q("[data-start-bubble-agent]")!.click());
    expect(fx.state.openPage).toHaveBeenCalledWith("agent-config.newAgent", { host: "local" });
  });

  it("goes away by itself once a project has a Director, and while there is no agent", async () => {
    noteFreshStart();
    fx.state.sidebar = { active: [], retired: [], projects: { projects: [] } };
    await mount();
    expect(q("[data-start-bubble]")).toBeNull();
    fx.state.sidebar = { active: [{ cutexSessionId: "a1" }], retired: [], projects: { projects: [{ project_id: "p", director_cutex_session_id: "a1" }] } };
    await mount();
    expect(q("[data-start-bubble]")).toBeNull();
  });

  it("不再显示: remembered (synced guide id), the bar's two entries are ringed, and only 我知道了 ends it", async () => {
    noteFreshStart();
    const input = document.createElement("input");
    document.body.append(input);
    await mount();
    act(() => q<HTMLButtonElement>("[data-start-bubble-dismiss]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(q("[data-start-bubble]")).toBeNull();
    expect(getGuides().seen).toContain("start.bubble");
    expect(document.querySelectorAll("[data-start-spotlight-ring]").length).toBe(2);
    expect(q("[data-start-spotlight]")?.hasAttribute("data-folded")).toBe(false);
    expect(q("[data-start-spotlight-note]")?.textContent).toContain("start.spotlight.text");
    // Typing elsewhere keeps its focus; Esc, a click elsewhere and time do not close it.
    input.focus();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      document.body.click();
    });
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(document.activeElement).toBe(input);
    expect(q("[data-start-spotlight]")).toBeTruthy();
    // Survives a restart until confirmed.
    act(() => root.unmount());
    root = createRoot(div);
    await mount();
    expect(q("[data-start-spotlight]")).toBeTruthy();
    expect(document.activeElement).toBe(input);
    // 我知道了 is a real button (Tab reaches it, Enter presses it).
    const ok = q<HTMLButtonElement>("[data-start-spotlight-ok]")!;
    expect(ok.tagName).toBe("BUTTON");
    act(() => ok.click());
    expect(q("[data-start-spotlight]")).toBeNull();
    expect(getStartState().spotlight).toBe(false);
    input.remove();
  });

  it("from the keyboard, the focus moves on to 我知道了 (不再显示 itself goes away)", async () => {
    noteFreshStart();
    await mount();
    const dismiss = q<HTMLButtonElement>("[data-start-bubble-dismiss]")!;
    dismiss.focus();
    act(() => dismiss.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(document.activeElement).toBe(q("[data-start-spotlight-ok]"));
  });

  it("entries folded away: the ⋯ that holds them is ringed instead", async () => {
    windowBar(["agent-config.newAgent", "fold"]);
    noteFreshStart();
    await mount();
    act(() => q<HTMLButtonElement>("[data-start-bubble-dismiss]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(document.querySelectorAll("[data-start-spotlight-ring]").length).toBe(2);
    expect(q("[data-start-spotlight]")?.hasAttribute("data-folded")).toBe(true);
    expect(q("[data-start-spotlight-note]")?.textContent).toContain("start.spotlight.textFolded");
  });

  it("帮助 → 开始使用 brings it back after 不再显示", async () => {
    noteFreshStart();
    await mount();
    act(() => q<HTMLButtonElement>("[data-start-bubble-dismiss]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    act(() => q<HTMLButtonElement>("[data-start-spotlight-ok]")!.click());
    expect(q("[data-start-bubble]")).toBeNull();
    act(() => reopenStartBubble());
    expect(q("[data-start-bubble]")).toBeTruthy();
    expect(getGuides().seen).toContain("start.bubble");
  });
});
