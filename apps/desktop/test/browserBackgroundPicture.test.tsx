// @vitest-environment jsdom
// PA dr-9212239: while an agent holds a background tab, a click on its picture no longer brings it to the front (that
// reloaded the page in front and the agent's next keystroke carried it back, a second reload). 显示到前台 still does.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/modules/browser/thumbnails", () => ({ useBrowserThumbnail: () => null }));
const { BrowserBackgroundView } = await import("../src/renderer/src/modules/browser/BrowserBackgroundView");

let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (agentName?: string) => {
  const onFront = vi.fn();
  act(() => root.render(h(BrowserBackgroundView, { hostId: "local", tabKey: "t", title: "Tickets", handover: false, operating: false, agentName, onFront })));
  return onFront;
};

describe("background tab picture", () => {
  it("held by an agent: the picture is display only; 显示到前台 brings it to the front", () => {
    const onFront = render("小爱");
    const picture = host.querySelector<HTMLElement>("[data-browser-background-picture]")!;
    expect(picture.tagName).toBe("DIV");
    act(() => picture.click());
    expect(onFront).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>("[data-browser-front]")!.click());
    expect(onFront).toHaveBeenCalledOnce();
  });
  it("no agent holds it: the picture still brings it to the front", () => {
    const onFront = render(undefined);
    const picture = host.querySelector<HTMLElement>("[data-browser-background-picture]")!;
    expect(picture.tagName).toBe("BUTTON");
    act(() => picture.click());
    expect(onFront).toHaveBeenCalledOnce();
  });
});
