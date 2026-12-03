// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { shelfLauncherSections } from "../src/renderer/src/lib/emptyShelfLaunchers";

const state = vi.hoisted(() => ({ items: [] as any[], launch: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({ useSideRegistry: () => new Map() }));
vi.mock("../src/renderer/src/lib/lazyPage", () => ({ preloadPage: vi.fn() }));
// launchable(includePages, { status: false }) leaves the status panels out (the real one; this stub filters alike).
vi.mock("../src/renderer/src/lib/sideMenus", () => ({ launchable: (_pages: boolean, o: { status?: boolean } = {}) => (o.status === false ? state.items.filter((i) => i.group !== "status") : state.items), launch: state.launch }));
import { useShelfActions } from "../src/renderer/src/lib/shelfActions";
import { EmptyShelfLaunchers } from "../src/renderer/src/components/side/EmptyShelfLaunchers";

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => { act(() => root.render(null)); state.launch.mockClear(); useShelfActions.setState({ actions: [] }); });

it("groups metadata, has no 状态 section (owner 2026-12-03), and accepts unknown module launchers without a feature list", () => {
  const items = [
    { id: "third-party", group: "tool" as const },
    { id: "notes", category: "content" as const },
    { id: "alarm", category: "content" as const, group: "status" as const },
    { id: "files", category: "content" as const },
  ];
  expect(shelfLauncherSections(items)).toEqual([
    { section: "content", entries: [items[1], items[3]] },
    { section: "tool", entries: [items[0]] },
  ]);
  expect(shelfLauncherSections([])).toEqual([]);
  expect(shelfLauncherSections([items[0]!])).toEqual([{ section: "tool", entries: [items[0]] }]);
});

it("keeps DOM focus order equal to reading order, uses large icons, and opens the originating page", () => {
  const Icon = ({ size }: { size: number }) => <svg width={size} height={size} />;
  state.items = [
    { kind: "extension", label: "Maidling", Icon, params: { x: 1 } },
    { kind: "content", category: "content", label: "Files", Icon, params: {} },
    { kind: "status:custom", group: "status", label: "Status", Icon, params: {} },
  ];
  act(() => root.render(<EmptyShelfLaunchers pageId="original-page" />));
  const buttons = [...host.querySelectorAll("button")];
  // The status panel gets no tile: its chip over the input / the Shelf's ＋ menu open it.
  expect(buttons.map((b) => b.textContent)).toEqual(["Files", "Maidling"]);
  expect([...host.querySelectorAll("h4")].map((h) => h.textContent)).not.toContain("side.launcher.status");
  expect(buttons.every((b) => b.tabIndex === 0)).toBe(true);
  expect(buttons.every((b) => b.querySelector("svg")?.getAttribute("width") === "22")).toBe(true);
  act(() => buttons[1]!.click());
  expect(state.launch).toHaveBeenCalledWith("extension", { x: 1 }, "original-page");
  act(() => root.render(<EmptyShelfLaunchers pageId={null} />));
  act(() => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(state.launch).toHaveBeenLastCalledWith("content", {}, null);
});

it("renders the existing empty availability message without empty group headings", () => {
  state.items = [];
  act(() => root.render(<EmptyShelfLaunchers pageId="empty" />));
  expect(host.textContent).toBe("side.launcher.none");
  expect(host.querySelector("section")).toBeNull();
});

it("limits a retained preview page to its source launcher", () => {
  const Icon = () => <svg />;
  state.items = [
    { kind: "workspace.files", label: "Files", Icon, params: {} },
    { kind: "browser.tab", label: "Browser", Icon, params: {} },
  ];
  act(() => root.render(<EmptyShelfLaunchers pageId={null} kinds={["workspace.files"]} />));
  expect([...host.querySelectorAll("button")].map(b => b.textContent)).toEqual(["Files"]);
  act(() => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(state.launch).toHaveBeenCalledWith("workspace.files", {}, null);
});

// Shelf actions (owner 2026-12-02: 百度网盘 is in the Shelf, WhatsApp was not) come with launchable() as
// action:<id> kinds (test/sideLaunchers covers the list); the tile names the action and launch() runs it.
it("a Shelf action's tile sits among the launchers by order, names its action and launches its kind", () => {
  const Icon = () => <svg />;
  state.items = [
    { kind: "baidu-pan.page", category: "content", label: "百度网盘", Icon, params: {}, order: 460 },
    { kind: "action:whatsapp.open", category: "content", group: "tool", label: "WhatsApp", Icon, params: null, order: 470 },
    { kind: "notes", category: "content", label: "Notes", Icon, params: {}, order: 500 },
  ];
  act(() => root.render(<EmptyShelfLaunchers pageId="page-1" />));
  expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["百度网盘", "WhatsApp", "Notes"]);
  const tile = host.querySelector<HTMLButtonElement>('[data-shelf-action="whatsapp.open"]')!;
  act(() => tile.click());
  expect(state.launch).toHaveBeenCalledWith("action:whatsapp.open", null, "page-1");
  // A page limited to some kinds offers no action.
  act(() => root.render(<EmptyShelfLaunchers pageId={null} kinds={["notes"]} />));
  expect(host.querySelector("[data-shelf-action]")).toBeNull();
});
