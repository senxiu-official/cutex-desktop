// @vitest-environment jsdom
// Long lists batch 2, review e86a1cf04 P2-6 (list inventory section 2, #11 and #14): 协作 › 个人助理之间的联络 and 外观 ›
// 我的聊天气泡's assistants show five by name and 「全部（M）›」, which lists them all in place (filter, pages, 返回).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string, p?: object) => (p ? `${k} ${JSON.stringify(p)}` : k), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({ ...(await original<object>()), useTargetHostId: () => "local" }));
vi.mock("../src/renderer/src/lib/settingsHost", async (original) => ({ ...(await original<object>()), useSettingsTarget: () => ({ hostId: "local" }) }));
vi.mock("../src/renderer/src/modules/chat-bubbles/skin", async (original) => ({ ...(await original<object>()), useBubblesSupported: () => true }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useModulePref: (_id: string, _key: string, fallback: unknown) => [fallback, () => {}] }));
vi.mock("../src/renderer/src/modules/chat-bubbles/Picker", async (original) => ({
  ...(await original<object>()),
  BubbleChoice: ({ label }: { label: unknown }) => h("div", { "data-bubble-choice": "" }, label as never),
}));

const { AssistantContactsEntry } = await import("../src/renderer/src/components/settings/SecuritySettings");
const { MyBubbleSection } = await import("../src/renderer/src/modules/chat-bubbles/Cards");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Seven assistants, listed by the host out of name order.
const NAMES = ["Gina", "Bea", "Fay", "Ada", "Eve", "Cat", "Dot"];
let root: Root;
let box: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  usePa.setState({ byHost: { local: { assistants: NAMES.map((name, i) => ({ id: `pa${i}`, lifecycle: "active", sessionId: null, config: { name } })) } } } as never);
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const shown = () => NAMES.filter((n) => box.textContent!.includes(n)).sort();
const openAll = () => act(() => { const all = [...box.querySelectorAll<HTMLElement>("[data-settings-subpage]")].find((el) => el.textContent!.includes("list.all"))!; (all.querySelector("button") ?? all).click(); });
const back = () => act(() => [...box.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());

describe.each([
  ["个人助理之间的联络 (#11)", () => h(AssistantContactsEntry)],
  ["我的聊天气泡 (#14)", () => h(MyBubbleSection)],
])("%s", (_, node) => {
  it("five by name and 「全部（7）」; 全部 lists all seven in place; 返回 goes back", async () => {
    await act(async () => root.render(node()));
    expect(shown()).toEqual(["Ada", "Bea", "Cat", "Dot", "Eve"]);
    expect(box.querySelector("[data-list-preview]")?.getAttribute("data-list-preview")).toBe("7");
    openAll();
    expect(shown()).toHaveLength(7);
    expect(box.querySelector("[data-settings-list-filter] input")).not.toBeNull();
    back();
    expect(shown()).toHaveLength(5);
  });
});

// Review 5e8bb1fa5 P3: by name as a person reads it (lib/longList byName): 「M2」 before 「M10」, in both lists.
describe.each([
  ["个人助理之间的联络", () => h(AssistantContactsEntry)],
  ["我的聊天气泡", () => h(MyBubbleSection)],
])("%s: numbers by value", (_, node) => {
  it("the fifth of Ada, Bea, Cat, Dot, M10, M2 is M2", async () => {
    usePa.setState({ byHost: { local: { assistants: ["M10", "Dot", "M2", "Ada", "Cat", "Bea"].map((name, i) => ({ id: `n${i}`, lifecycle: "active", sessionId: null, config: { name } })) } } } as never);
    await act(async () => root.render(node()));
    const preview = box.querySelector("[data-list-preview]")!.textContent!;
    expect(preview).toContain("M2");
    expect(preview).not.toContain("M10");
  });
});
