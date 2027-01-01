// @vitest-environment jsdom
// Owner 2026-12-28 (「浏览器工具的顶栏一直在闪」): at the threshold width the browser's identity button flipped between its
// mark and mark + name every frame, and the tabs and their × with it. The header goes compact on what it has, counting
// every part that folds (Actions, mode buttons, the tab row's lead) at its full width, with a hysteresis band to come
// back (components/side/SideCard useHeaderCompact, lib/tabFit headerCompact). Layout is simulated: jsdom lays nothing out.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Globe } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SideComponentItem } from "../src/renderer/src/modules/slots";

const env = vi.hoisted(() => ({
  registry: new Map<string, { moduleId: string; item: Partial<SideComponentItem> }>(),
  frames: new Set<() => void>(),
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: () => ({ status: "opened" }), toggleSideColumn: () => {} }));
vi.mock("../src/renderer/src/lib/sideComponents", async (importOriginal) => ({ ...(await importOriginal<object>()), sideRegistry: () => env.registry }));
const NONE: unknown[] = [], STATUSES = new Map();
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => NONE, statuses: () => STATUSES, modules: NONE }),
}));
// Every resize observer of the card runs once per simulated frame.
vi.mock("../src/renderer/src/lib/resizeHub", () => ({
  sharedResizeObserver: (cb: () => void) => { env.frames.add(cb); return { observe: () => {}, unobserve: () => {}, disconnect: () => { env.frames.delete(cb); } }; },
}));

const { SideCardView } = await import("../src/renderer/src/components/side/SideCard");
const { usePaneHeaderCompact } = await import("../src/renderer/src/lib/paneHeader");
const { emptyLayout } = await import("../src/renderer/src/lib/sideLayout");
const { useSide } = await import("../src/renderer/src/lib/sideLayoutStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Simulated widths: the identity button (TabRowLead) is 140 px with its name, 30 px as a mark; the card's grip and the
// rest of the header are 30 px; the Actions 40 px; the mode buttons 20 px; the tab row takes what is left.
const LEAD_FULL = 140, LEAD_MARK = 30, GRIP = 30, ACTIONS = 40, MODES = 20;
let header = 0;
const width = (el: Element): number => {
  if (el.matches("[data-side-card-head]")) return header;
  if (el.matches('[data-side-tab-row-part="TabRowLead"]')) return el.querySelector("[data-identity-name]") ? LEAD_FULL : LEAD_MARK;
  if (el.matches("[data-side-actions]")) return ACTIONS;
  if (el.matches("[data-side-mode-buttons]")) return MODES;
  if (el.matches("[data-side-tab-row]")) {
    const head = el.closest("[data-side-card-head]")!;
    const lead = head.querySelector('[data-side-tab-row-part="TabRowLead"]');
    return header - GRIP - (lead ? width(lead) : 0) - ACTIONS - MODES;
  }
  return 0;
};
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return width(this as Element); } });
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return width(this as Element); } });

/** The browser's identity button: its name only while the header is not compact (as IdentitySwitcher). */
function Lead() {
  const compact = usePaneHeaderCompact();
  return h("span", null, h("span", null, "◉"), !compact && h("span", { "data-identity-name": "" }, "Persona"));
}
const item = {
  titleKey: "browser.title", icon: Globe, instances: "multi", defaultBinding: "host", placement: { home: "browser" }, tabRow: "always",
  parseParams: (p: unknown) => p, init: (p: unknown) => p, useTab: () => ({ title: "" }), Body: () => null,
  Actions: () => h("span", null, "⋯"), TabRowLead: Lead,
  launcher: { order: 700, pin: "default", params: () => ({ url: "about:blank" }) },
} as unknown as SideComponentItem;

function mount() {
  const layout = emptyLayout();
  layout.open = true; layout.activePage = "p1";
  layout.pages = [{ id: "p1", groups: ["browser"], cards: [{ id: "c1", kind: "browser.tab", tabs: ["t1"], active: "t1", size: 1, collapsed: false }] }];
  layout.instances.t1 = { kind: "browser.tab", binding: { kind: "host", hostId: "h" }, key: null, state: { url: "about:blank" }, v: 1, pinned: true, lastActiveAt: 0 };
  env.registry = new Map([["browser.tab", { moduleId: "browser", item }]]);
  useSide.setState({ scope: "host:h", layout, mode: null, revealed: {}, tabInfo: { t1: { title: "Account Home" } }, flash: null, focusedCard: null });
  const el = document.createElement("div"); document.body.append(el);
  act(() => createRoot(el).render(h(SideCardView, { page: layout.pages[0]!, card: layout.pages[0]!.cards[0]!, entry: { moduleId: "browser", item } as never,
    tabs: ["t1"], shown: "t1", height: null, folded: false, single: true, edge: null, target: null, currentWidth: () => header })));
  return el;
}
/** Run the card's resize observers once per frame; the name's presence each frame. */
function frames(el: HTMLElement, n: number): boolean[] {
  const seen: boolean[] = [];
  for (let i = 0; i < n; i++) {
    act(() => { for (const cb of [...env.frames]) cb(); });
    seen.push(!!el.querySelector("[data-identity-name]"));
  }
  return seen;
}

beforeEach(() => { document.body.innerHTML = ""; env.frames.clear(); });

describe("pane header compact at the threshold (no flashing)", () => {
  it("at every width from wide to narrow, the state settles in one frame and then never switches", () => {
    for (header = 520; header >= 200; header -= 7) {
      document.body.innerHTML = ""; env.frames.clear();
      const el = mount();
      const seen = frames(el, 12).slice(1);
      expect(new Set(seen).size, `header ${header}px: ${seen.join(",")}`).toBe(1);
    }
  }, 30_000); // ~46 mounts × 12 frames: slow under a full parallel run
  it("narrowing goes compact, and widening comes back only past the hysteresis band", () => {
    header = 520;
    const el = mount();
    expect(frames(el, 3).at(-1)).toBe(true);
    header = 300; expect(frames(el, 5)).toEqual([false, false, false, false, false]);
    // Just wide enough again at full size, but inside the band: stays compact.
    header = 380; expect(frames(el, 5).every(name => !name)).toBe(true);
    header = 520; expect(frames(el, 3).at(-1)).toBe(true);
  });
});
