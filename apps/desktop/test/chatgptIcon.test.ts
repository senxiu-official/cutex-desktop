// ChatGPT's own Shelf page draws the OpenAI blossom as line art (owner 2026-12-05): the browser.site component's icon
// (Rail kind icon, launchers, ＋ menus, module list) and its fixed page's icon; a brand mark the page icon picker does
// not offer; a fixed page made with the old robot icon gets it on load. ui-icons OpenAiBlossom (Tabler, MIT).
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { ICONS } = await import("@cutex-desktop/ui-icons");
const { OpenAiBlossom } = await import("../../../packages/ui-icons/src/custom");
const { PAGE_ICON_COMPONENTS, PICKABLE_PAGE_ICONS } = await import("../src/renderer/src/lib/shelfIcons");
const { sanitizeLayout } = await import("../src/renderer/src/lib/sideLayout");

describe("the ChatGPT preset's icon", () => {
  it("the site component, its fixed page and the page icon are the OpenAI line-art mark", () => {
    expect(ICONS.chatgpt).toBe(OpenAiBlossom);
    const site = MODULES.find((m) => m.id === "browser")!.contributes!["side.component"]!.find((c) => c.id === "browser.site")!;
    expect(site.icon).toBe(ICONS.chatgpt);
    expect(site.placement?.fixedPage?.icon).toBe("chatgpt");
    expect(PAGE_ICON_COMPONENTS.chatgpt).toBe(ICONS.chatgpt);
  });
  it("a brand mark: not in the page icon picker", () => {
    expect(PICKABLE_PAGE_ICONS).not.toContain("chatgpt");
    expect(PICKABLE_PAGE_ICONS).toContain("bot");
  });
  it("a ChatGPT fixed page stored with the robot icon loads with the mark; other pages keep theirs", () => {
    const raw = {
      open: true, activePage: "p1", seq: 10, overrides: {}, chips: [],
      shelves: [{ id: "s1", side: "right", active: "p1", options: { allowMixing: false, railPlacement: "outer" } }],
      instances: {},
      pages: [
        { id: "p1", groups: ["chatgpt"], shelf: "s1", icon: "bot", kept: true, shared: true, fixedHome: "chatgpt", cards: [] },
        { id: "p2", groups: [], shelf: "s1", icon: "bot", kept: true, cards: [] },
      ],
    };
    const l = sanitizeLayout(raw);
    expect(l.pages.map((p) => p.icon)).toEqual(["chatgpt", "bot"]);
  });
});
