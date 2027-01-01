// @vitest-environment jsdom
// 需要你 (owner 2026-11-05): the tray's 通知中心 (always there, dim at 0), the status-row bell (only while something
// waits, no avatars) and the one list both open: paged, 「就在这里」 on agents on screen, a row opens the agent where its
// need is handled, × hides it, Esc closes back to the button, and the panel opens away from the tray's edge.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Item = { chip: { id: string; key: string; hostId: string; name: string; signal: string }; host: string; key: string; row: undefined; need: { count: number; reasons: string[]; askIds: string[] } | undefined };
const fx = vi.hoisted(() => ({ items: [] as Item[], here: "", elsewhere: 0, strip: true, activate: vi.fn(), dismiss: vi.fn(), scope: vi.fn(), settings: vi.fn(), identity: [] as { hostId: string; code: string }[], canConfirm: false, confirm: vi.fn(), openSettings: vi.fn(), settingsHost: vi.fn(), notify: vi.fn(), reveal: vi.fn() }));
vi.mock("../src/renderer/src/lib/settingsSearchView", () => ({ requestSettingsReveal: fx.reveal }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => `${key}${v ? JSON.stringify(v) : ""}` }) }));
vi.mock("../src/renderer/src/lib/needsYouView", async (orig) => ({ ...(await orig<object>()), useNeedsYouView: () => ({ items: fx.items, elsewhere: fx.elsewhere, identity: fx.identity, scope: { showHostMarks: false, host: (id: string) => ({ view: { label: id === "remote" ? "Remote" : id } }) } }) }));
vi.mock("../src/renderer/src/lib/hostOwnership", () => ({ useHostOwnership: () => ({ canConfirmHere: fx.canConfirm, confirmMine: fx.confirm }) }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ setSettingsHost: fx.settingsHost }));
vi.mock("../src/renderer/src/store", () => { const state = { notify: fx.notify, openSettings: fx.openSettings }; const useApp = (sel: (s: typeof state) => unknown) => sel(state); useApp.getState = () => state; useApp.subscribe = () => () => {}; useApp.setState = () => {}; return { useApp }; });
vi.mock("../src/renderer/src/lib/attentionActivate", () => ({ activateAttention: fx.activate }));
vi.mock("../src/renderer/src/lib/needsYouDismiss", async (orig) => ({ ...(await orig<object>()), dismissNeed: fx.dismiss }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ setViewScope: fx.scope }));
vi.mock("../src/renderer/src/lib/workspaces", () => ({ isOnScreen: ({ key }: { key: string }) => key === fx.here }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ needsYouStrip: fx.strip }) }));
vi.mock("../src/renderer/src/lib/paneStore", () => ({ usePanes: () => null }));
vi.mock("../src/renderer/src/lib/sideLayoutStore", () => ({ useSide: () => null }));
vi.mock("../src/renderer/src/lib/notifySettingsNav", () => ({ openNotifySettings: fx.settings }));
vi.mock("../src/renderer/src/lib/turnUnread", () => ({ markSeenOn: () => {} }));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({ StatusAvatar: () => h("i", { "data-avatar": "" }) }));

const { TrayNeedsYou, NeedsYouBell } = await import("../src/renderer/src/components/NeedsYou");

const item = (i: number, signal = "needsYou"): Item => ({
  chip: { id: `a${i}`, key: `h${i}:a${i}`, hostId: `h${i}`, name: `Name ${i}`, signal },
  host: `h${i}`,
  key: `h${i}:a${i}`,
  row: undefined,
  need: signal === "needsYou" ? { count: 1, reasons: ["approval"], askIds: [] } : undefined,
});

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  Object.assign(fx, { items: [], here: "", elsewhere: 0, strip: true, identity: [], canConfirm: false });
  for (const m of [fx.confirm, fx.openSettings, fx.settingsHost, fx.notify, fx.reveal]) m.mockReset();
  fx.activate.mockClear();
  fx.dismiss.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (node: ReturnType<typeof h>) => act(() => root.render(node));
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
const list = () => document.querySelector<HTMLElement>("[data-needs-list]");
const tray = () => host.querySelector<HTMLElement>("[data-tray-needs]")!;

describe("the tray's 通知中心", () => {
  it("is always there: dim with no number at 0, and its list says nothing waits", () => {
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    expect(tray().hasAttribute("data-empty")).toBe(true);
    expect(tray().querySelector("[data-count-badge]")).toBeNull();
    click(tray());
    expect(list()!.textContent).toContain("tray.needsEmpty");
    expect(list()!.querySelector("[data-need-row]")).toBeNull();
  });
  it("counts everyone, the agent on screen too (marked 就在这里), so switching agents does not change the number", () => {
    fx.items = [item(0), item(1, "error")];
    fx.here = "a0";
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    expect(tray().hasAttribute("data-empty")).toBe(false);
    expect(tray().querySelector("[data-count-badge]")!.textContent).toBe("2");
    click(tray());
    const rows = [...list()!.querySelectorAll("[data-need]")];
    expect(rows.map((r) => r.textContent)).toEqual(["Name 0tray.needsHereagentStatus.reason.approval", "Name 1agentStatus.error"]);
    fx.here = "a1";
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    expect(tray().querySelector("[data-count-badge]")!.textContent).toBe("2");
  });
  it("pages past six rows; the pager only shows when there is more than one page", () => {
    fx.items = Array.from({ length: 13 }, (_, i) => item(i));
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    click(tray());
    expect(list()!.querySelectorAll("[data-need-row]")).toHaveLength(6);
    expect(list()!.textContent).toContain('tray.needsPage{"page":1,"pages":3}');
    click(list()!.querySelector('[aria-label="tray.needsNext"]'));
    expect(list()!.textContent).toContain("Name 6");
    expect(list()!.textContent).not.toContain("Name 0");
    fx.items = [item(0)];
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    expect(list()!.querySelector('[aria-label="tray.needsNext"]')).toBeNull();
    expect(list()!.textContent).toContain("Name 0");
  });
  // Owner 2026-12-26 (「翻页时闪来闪去」): the panel is anchored at its bottom, so a shorter last page moved its top edge
  // and the pager. Every page keeps a full page's height (and the width is the panel's fixed w-80).
  it("turning pages keeps the panel's size: the rows box is a full page high on every page", () => {
    fx.items = Array.from({ length: 8 }, (_, i) => item(i));
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    click(tray());
    const box = () => list()!.querySelector<HTMLElement>("[data-needs-rows]")!;
    const first = box().style.flex;
    // Six 2.75rem rows and the 0.375rem bottom padding (jsdom folds the calc).
    expect(first).toMatch(/^0 1 calc\((16\.875rem|6 \* 2\.75rem \+ 0\.375rem)\)$/);
    expect(list()!.className).toContain("w-80");
    click(list()!.querySelector('[aria-label="tray.needsNext"]'));
    expect(list()!.querySelectorAll("[data-need-row]")).toHaveLength(2);
    expect(box().style.flex).toBe(first);
    // One page: as high as its rows.
    fx.items = [item(0)];
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    expect(box().style.flex).toBe("");
  });
  // Owner 2026-12-26: 「已读和关闭暂时只记在本机」 never stands alone — each refusing host, named, with what settles it.
  describe("a host that cannot tell who this is", () => {
    const notice = () => list()!.querySelector<HTMLElement>("[data-needs-identity]");
    const action = () => notice()!.querySelector("button")!;
    it("no owner confirmed, and this desktop may confirm it: 「是我」 right there", async () => {
      fx.items = [item(0)];
      fx.identity = [{ hostId: "remote", code: "attention_owner_identity_unconfirmed" }];
      fx.canConfirm = true;
      fx.confirm.mockResolvedValue({ ok: true, value: null });
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      expect(notice()!.textContent).toContain('needsYou.identity.unconfirmed{"host":"Remote"}');
      expect(action().textContent).toBe("host.own.confirm");
      await act(async () => action().click());
      expect(fx.confirm).toHaveBeenCalledTimes(1);
      expect(notice()!.querySelector("[role=alert]")).toBeNull();
      expect(fx.openSettings).not.toHaveBeenCalled();
    });
    it("a refused 「是我」 says why in the line", async () => {
      fx.items = [item(0)];
      fx.identity = [{ hostId: "remote", code: "attention_owner_identity_unconfirmed" }];
      fx.canConfirm = true;
      fx.confirm.mockResolvedValue({ ok: false, error: { code: "owner_person_local_only", message: "" } });
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      await act(async () => action().click());
      // In the app's words (lib/unknownCode knownOr), not the host's English message.
      expect(notice()!.querySelector("[role=alert]")!.textContent).toBe("needsYou.identity.failed.owner_person_local_only");
      // A new refusal for the host starts clean.
      fx.identity = [{ hostId: "remote", code: "attention_person_binding_required" }];
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      expect(notice()!.querySelector("[role=alert]")).toBeNull();
      expect(notice()!.textContent).toContain("needsYou.identity.unknownDevice");
    });
    it("an unknown refusal code: generic words with the code", async () => {
      fx.items = [item(0)];
      fx.identity = [{ hostId: "remote", code: "attention_owner_identity_unconfirmed" }];
      fx.canConfirm = true;
      fx.confirm.mockResolvedValue({ ok: false, error: { code: "brand_new_refusal", message: "some English" } });
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      await act(async () => action().click());
      const text = notice()!.querySelector("[role=alert]")!.textContent!;
      expect(text).toContain("brand_new_refusal");
      expect(text).not.toContain("some English");
    });
    it("no owner confirmed, confirmable only elsewhere: opens that host's 主机信息", () => {
      fx.items = [item(0)];
      fx.identity = [{ hostId: "remote", code: "attention_owner_identity_unconfirmed" }];
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      expect(action().textContent).toBe("needsYou.identity.openHost");
      click(action());
      expect(fx.settingsHost).toHaveBeenCalledWith("remote");
      expect(fx.openSettings).toHaveBeenCalledWith("access", { anchor: "hostInfo" });
      expect(fx.reveal).toHaveBeenCalledWith("hostInfo");
      expect(list()).toBeNull();
    });
    it("this device unknown to the host: opens Settings › 你, whose host row remembers it", () => {
      fx.items = [item(0)];
      fx.identity = [{ hostId: "remote", code: "attention_person_binding_required" }];
      fx.canConfirm = true;
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      expect(notice()!.textContent).toContain('needsYou.identity.unknownDevice{"host":"Remote"}');
      click(action());
      expect(fx.confirm).not.toHaveBeenCalled();
      expect(fx.openSettings).toHaveBeenCalledWith("me", { anchor: "access" });
      // 你在各主机上 is far down Settings › 你: scrolled to and flashed (review P2-1).
      expect(fx.reveal).toHaveBeenCalledWith("access");
    });
    it("nothing refused: no line", () => {
      fx.items = [item(0)];
      render(h(TrayNeedsYou, { onUsed: () => {} }));
      click(tray());
      expect(notice()).toBeNull();
    });
  });

  it("a row opens the agent where its need is handled, on its own host, and closes the list", () => {
    fx.items = [item(0), item(1)];
    const used = vi.fn();
    render(h(TrayNeedsYou, { onUsed: used }));
    click(tray());
    click(list()!.querySelectorAll("[data-need-row]")[1]);
    expect(fx.activate).toHaveBeenCalledWith(fx.items[1]!.chip, fx.items[1]!.need, "h1");
    expect(used).toHaveBeenCalled();
    expect(list()).toBeNull();
  });
  it("× hides a need without opening it", () => {
    fx.items = [item(0)];
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    click(tray());
    click(list()!.querySelector('[aria-label="needsYou.dismiss"]'));
    expect(fx.dismiss).toHaveBeenCalledWith("h0:a0", fx.items[0]!.need);
    expect(fx.activate).not.toHaveBeenCalled();
  });
  it("settings entries: the header opens 通知 on the scope host, a row's gear its host at the event it waits on", async () => {
    const settled = () => act(async () => void (await vi.dynamicImportSettled()));
    fx.items = [item(0), item(1, "error")];
    fx.settings.mockClear();
    const used = vi.fn();
    render(h(TrayNeedsYou, { onUsed: used }));
    click(tray());
    click(list()!.querySelector("[data-needs-settings]"));
    await settled();
    expect(fx.settings).toHaveBeenLastCalledWith({});
    expect(list()).toBeNull();
    expect(used).toHaveBeenCalled();
    click(tray());
    click(list()!.querySelectorAll("[data-need-settings]")[0]);
    await settled();
    expect(fx.settings).toHaveBeenLastCalledWith({ hostId: "h0", event: "native.approval" });
    click(tray());
    // 出错 waits on no one event: the page, on its host.
    click(list()!.querySelectorAll("[data-need-settings]")[1]);
    await settled();
    expect(fx.settings).toHaveBeenLastCalledWith({ hostId: "h1" });
    expect(fx.activate).not.toHaveBeenCalled();
  });
  it("other hosts' waiting items are one line that shows all devices", () => {
    fx.elsewhere = 4;
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    click(tray());
    const other = [...list()!.querySelectorAll("button")].find((b) => b.textContent?.startsWith("needsYou.otherHosts"));
    click(other);
    expect(fx.scope).toHaveBeenCalled();
  });
  it("Esc closes back to the button; an outside click closes it", () => {
    render(h(TrayNeedsYou, { onUsed: () => {} }));
    click(tray());
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(tray());
    click(tray());
    act(() => document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(list()).toBeNull();
  });
  it("opens away from the tray's edge", () => {
    for (const [at, side] of [["bottom", "above"], ["top", "below"], ["left", "right"], ["right", "left"]] as const) {
      render(h("div", { "data-tray-at": at }, h(TrayNeedsYou, { key: at, onUsed: () => {} })));
      click(tray());
      expect(list()!.getAttribute("data-side")).toBe(side);
      click(tray());
    }
  });
});

describe("the status-row bell", () => {
  it("is not there while nothing waits, or when switched off in Settings", () => {
    render(h(NeedsYouBell));
    expect(host.querySelector("[data-needs-you-bell]")).toBeNull();
    fx.items = [item(0)];
    fx.strip = false;
    render(h(NeedsYouBell));
    expect(host.querySelector("[data-needs-you-bell]")).toBeNull();
  });
  it("is a bell and a number, no avatars or role words, and opens the same list above it", () => {
    fx.items = [item(0), item(1)];
    render(h(NeedsYouBell));
    const bell = host.querySelector<HTMLElement>("[data-needs-you-bell]")!;
    expect(bell.textContent).toBe("2");
    expect(bell.querySelector("[data-avatar]")).toBeNull();
    click(bell);
    expect(list()!.getAttribute("data-side")).toBe("above");
    expect(list()!.querySelectorAll("[data-need-row]")).toHaveLength(2);
  });
});
