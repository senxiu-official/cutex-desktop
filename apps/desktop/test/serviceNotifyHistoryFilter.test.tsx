// @vitest-environment jsdom
// 长列表 C (docs/ui/long-list.md): 服务通知's full history list gets a filter once long (title, body, service, 重要);
// while more pages can load the bar says it only looks at what is loaded; the page's few (`max`) get no filter.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceNotificationEntry } from "../src/shared/serviceNotifications";
import type { HistoryState } from "../src/renderer/src/modules/service-notify/data";
import type { ServiceView } from "../src/shared/ipc";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => ({}), ui: { notice: () => {} }, side: {} } }));
vi.mock("../src/renderer/src/modules/service-notify/open", () => ({ openServiceNotification: vi.fn() }));

const { HistoryList } = await import("../src/renderer/src/modules/service-notify/parts");
const { openServiceNotification } = await import("../src/renderer/src/modules/service-notify/open");
const { useShelfToast, dismissShelfToast } = await import("../src/renderer/src/lib/shelves");
const { translate } = await import("../src/renderer/src/i18n");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Math.floor(Date.now() / 1000);
const WORDS = ["apple", "banana", "cherry", "damson", "elder", "fig", "grape", "honeydew", "kiwi", "lemon"];
const entry = (i: number): ServiceNotificationEntry => ({
  id: `n${i}`, slug: i % 2 ? "shop" : "mail", cursor: i, desktop: true, phone: false,
  serviceName: i % 2 ? "Shop" : "Mail", title: `title ${WORDS[i]}`, body: `body ${WORDS[(i + 5) % WORDS.length]}-x`,
  priority: "normal", target: null, createdAt: NOW - i * 60, deliverUntil: NOW + 86_400,
});
const history = (extra: Partial<HistoryState> = {}): HistoryState => ({
  entries: WORDS.map((_, i) => entry(i)), error: null, loading: false, more: false, retention: null, atBound: false,
  loadMore: () => {}, reload: () => {}, ...extra,
});

let root: Root | undefined;
let box: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); });
const render = (props: { history: HistoryState; grouped?: boolean; max?: number; services?: ServiceView[] }) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(h(HistoryList, { hostId: "local", services: null, grouped: false, ...props })));
  return box;
};
const setInput = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const filterInput = (out: HTMLElement) => out.querySelector("[data-settings-list-filter] input") as HTMLInputElement | null;
const titles = (out: HTMLElement) => WORDS.filter((w) => out.textContent!.includes(`title ${w}`));

describe("服务通知 history: 长列表 C filter", () => {
  it("reports a rejected history open in the window without its IPC diagnostic", async () => {
    const e: ServiceNotificationEntry = { ...entry(0), target: { kind: "service" } };
    const out = render({ history: history({ entries: [e] }), services: [{ slug: e.slug } as ServiceView] });
    vi.mocked(openServiceNotification).mockRejectedValueOnce(Error("Error invoking remote method 'daemon:invoke': Error: service_not_found: /private-fixture/id"));
    const open = out.querySelector<HTMLButtonElement>('button[data-tip="service-notify.history.openHint"]')!;
    await act(async () => { open.click(); });
    expect(openServiceNotification).toHaveBeenCalledTimes(1);
    const toast = useShelfToast.getState().toast;
    expect(toast?.text).toContain(translate("services.gone"));
    expect(toast?.text).not.toMatch(/private-fixture|daemon:invoke|remote method/);
    if (toast) dismissShelfToast(toast.id);
  });

  it("over 8 entries the full list offers a filter; the title narrows the rows", () => {
    const out = render({ history: history() });
    expect(titles(out)).toHaveLength(10);
    const input = filterInput(out);
    expect(input).not.toBeNull();
    setInput(input!, "CHERRY");
    // "cherry" is entry 2's title and entry 7's body.
    expect(titles(out)).toEqual(["cherry", "honeydew"]);
    setInput(input!, "title cherry");
    expect(titles(out)).toEqual(["cherry"]);
  });
  it("the body narrows too, grouped by service as well", () => {
    const out = render({ history: history(), grouped: true });
    setInput(filterInput(out)!, "kiwi-x");
    expect(titles(out)).toEqual(["damson"]);
  });
  it("a query that keeps none says so; with more pages to load the bar and the note say loaded-only", () => {
    const out = render({ history: history({ more: true }) });
    expect(out.querySelector("[data-list-loaded-only]")).not.toBeNull();
    setInput(filterInput(out)!, "zucchini");
    expect(titles(out)).toHaveLength(0);
    expect(out.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("loaded");
  });
  it("without more pages, no loaded-only words", () => {
    const out = render({ history: history() });
    expect(out.querySelector("[data-list-loaded-only]")).toBeNull();
    setInput(filterInput(out)!, "zucchini");
    expect(out.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("");
  });
  it("the page's few (`max`) get no filter", () => {
    const out = render({ history: history({ more: true }), max: 3 });
    expect(filterInput(out)).toBeNull();
    expect(out.querySelector("[data-long-list-bar]")).toBeNull();
    expect(titles(out)).toHaveLength(3);
  });
  // Review baad8760d: history refreshed to nothing while a query is typed keeps the filter (to clear it), one notice only.
  it("history emptied under a query keeps the filter and shows only the empty state", () => {
    const out = render({ history: history() });
    setInput(filterInput(out)!, "cherry");
    act(() => root!.render(h(HistoryList, { hostId: "local", services: null, grouped: false, history: history({ entries: [] }) })));
    expect(filterInput(out)?.value).toBe("cherry");
    expect(out.textContent).toContain("service-notify.history.empty");
    expect(out.querySelector("[data-list-filter-none]")).toBeNull();
  });
});
