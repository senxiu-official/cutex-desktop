// @vitest-environment jsdom
// 这些词是什么意思 (modules/start/Concepts, feature inventory 2026-12-18 D): eleven words with one sentence each, shown at
// the bottom of 开始使用 and on 帮助; 在哪 only where it can show something.
import { createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  state: { features: new Set<string>(), openSettings: vi.fn(), openPage: vi.fn() },
  replayGuide: vi.fn(),
  openSide: vi.fn(),
}));

vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (s: typeof fx.state) => unknown) => select(fx.state), { getState: () => fx.state }),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: fx.openSide }));
vi.mock("../src/renderer/src/lib/appWindowSet", () => ({ activeAppDocument: () => document }));
vi.mock("../src/renderer/src/lib/guides", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/src/lib/guides")>()),
  replayGuide: fx.replayGuide,
}));

const { ConceptList, ConceptsFold } = await import("../src/renderer/src/modules/start/Concepts");
const { CONCEPTS } = await import("../src/renderer/src/modules/start/conceptPlaces");
const { PERSONAL_ASSISTANTS_FEATURE } = await import("../src/shared/personalAssistants");
const { zhCN } = await import("../src/renderer/src/modules/start/i18n");
const { en } = await import("../src/renderer/src/modules/start/i18n.en");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let div: HTMLDivElement;
let root: Root;
const rows = () => [...div.querySelectorAll("[data-concept]")].map((r) => r.getAttribute("data-concept"));
const where = () => [...div.querySelectorAll("[data-concept-where]")].map((b) => b.getAttribute("data-concept-where"));

beforeEach(() => {
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  fx.state.features = new Set();
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  div.remove();
  document.querySelectorAll("[data-fake-anchor]").forEach((n) => n.remove());
});

describe("这些词是什么意思", () => {
  it("has eleven words, each with a term and a sentence in zh-CN and en", () => {
    expect(CONCEPTS.map((c) => c.id)).toEqual(["project", "director", "delegation", "next", "shelf", "todo", "account", "runtime", "assistant", "service", "identity"]);
    for (const c of CONCEPTS) {
      for (const part of ["term", "text"]) {
        const key = `start.concepts.${c.id}.${part}`;
        expect(zhCN[key as keyof typeof zhCN], key).toBeTruthy();
        expect(en[key as keyof typeof en], key).toBeTruthy();
      }
    }
  });

  it("leaves out the personal assistant on a host without it; 在哪 only where something can show", async () => {
    await act(async () => root.render(h(ConceptList)));
    expect(rows()).toEqual(["project", "director", "delegation", "next", "shelf", "todo", "account", "runtime", "service", "identity"]);
    // No project group, delegation card or service link on screen: those tips would show nothing.
    expect(where()).toEqual(["next", "shelf", "todo", "account", "runtime", "identity"]);
  });

  it("offers an anchored tip once its place is on screen, and each 在哪 goes to its place", async () => {
    fx.state.features = new Set([PERSONAL_ASSISTANTS_FEATURE]);
    const card = document.createElement("div");
    card.setAttribute("data-delegation-card", "");
    card.setAttribute("data-fake-anchor", "");
    document.body.append(card);
    await act(async () => root.render(h(ConceptList)));
    expect(rows()).toContain("assistant");
    expect(where()).toEqual(["delegation", "next", "shelf", "todo", "account", "runtime", "assistant", "identity"]);
    const click = (id: string) => act(() => div.querySelector<HTMLButtonElement>(`[data-concept-where=${id}]`)!.click());
    click("delegation");
    expect(fx.replayGuide).toHaveBeenCalledWith("tip.delegation");
    click("shelf");
    expect(fx.replayGuide).toHaveBeenCalledWith("panel.shelf");
    click("todo");
    expect(fx.openSide).toHaveBeenCalledWith("conversation.agentView", {}, { focus: true, reveal: true });
    click("account");
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles");
    click("identity");
    expect(fx.state.openSettings).toHaveBeenCalledWith("browser");
    click("assistant");
    expect(fx.state.openPage).toHaveBeenCalledWith("personal-assistants.page");
  });

  it("is folded at the bottom of 开始使用 until opened", async () => {
    await act(async () => root.render(h(ConceptsFold)));
    expect(div.querySelector("[data-concepts]")).toBeNull();
    const details = div.querySelector<HTMLDetailsElement>("[data-concepts-fold]")!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(div.querySelector("[data-concepts]")).toBeTruthy();
  });
});
