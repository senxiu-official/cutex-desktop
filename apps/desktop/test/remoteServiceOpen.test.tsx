// @vitest-environment jsdom
// A remote host's service never opens its cutex `url` (`http://workstation:<port>`, the daemon machine's name) in the system
// browser (owner 2026-11-23: Remote reached EVA over the relay, Tailscale down, every such open failed). It opens in the
// in-app tab (view ticket over the app's own connection) — in the 公共区 while the Shelf shows another host (owner
// 2026-12-05); when it cannot open a notice says why — the window-wide toast (components/side/ShelfToast), not the composer notice, which shows only beside an open
// conversation (cross-review 2026-11-23: on the home page / 服务 page the click looked dead). 「在系统浏览器中打开」
// is disabled for it. This machine's services keep their loopback URL. lib/services.ts.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sideOpen = vi.fn();
const openService = vi.fn();
const openExternal = vi.fn();
let shownHost = "local";

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openService: (...a: unknown[]) => openService(...a), openExternal: (...a: unknown[]) => openExternal(...a) },
  apiFor: () => ({ openService: (...a: unknown[]) => openService(...a), openExternal: (...a: unknown[]) => openExternal(...a) }),
  bridge: {},
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: (...a: unknown[]) => sideOpen(...a) } } }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: (h: string) => h === shownHost }));

import { openService as open, openServiceExternal, reportServiceOpenFailure, serviceFailure, serviceMenu, systemBrowserOpens } from "../src/renderer/src/lib/services";
import { useShelfToast } from "../src/renderer/src/lib/shelves";
import { ShelfToast } from "../src/renderer/src/components/side/ShelfToast";
import { I18nProvider, translate } from "../src/renderer/src/i18n";
import { useApp } from "../src/renderer/src/store";
import { LOCAL_HOST_ID } from "../src/shared/hosts";
import type { ServiceView } from "../src/shared/ipc";
import type { MenuEntry } from "../src/renderer/src/lib/contextMenu";

const notify = vi.fn();
const svc = { slug: "board", displayName: "看板", runtime: "managed", health: "reachable", url: "http://workstation:26180/", localUrl: "http://127.0.0.1:26180/" } as unknown as ServiceView;
const REMOTE = "ssh-eva";
let host: HTMLDivElement;
let root: Root;

/** The toast as drawn (null: none on screen). No conversation / composer is mounted: only the window-wide toast. */
const toastOnScreen = () => document.querySelector("[data-shelf-toast]")?.textContent ?? null;
const run = async (fn: () => Promise<unknown>) => {
  await act(async () => {
    await fn();
  });
};

beforeEach(() => {
  sideOpen.mockReset();
  openService.mockReset().mockResolvedValue({ slug: "board", url: "http://workstation:26180/", localUrl: "http://127.0.0.1:26180/" });
  openExternal.mockReset().mockResolvedValue(undefined);
  notify.mockReset();
  shownHost = LOCAL_HOST_ID;
  useApp.setState({ notify, hosts: { active: LOCAL_HOST_ID, hosts: [{ id: REMOTE, label: "EVA" }] } as never });
  act(() => useShelfToast.setState({ toast: null }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(h(I18nProvider, null, h(ShelfToast))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  act(() => useShelfToast.setState({ toast: null }));
});

describe("a remote host's service", () => {
  it("only this machine opens services in the system browser", () => {
    expect(systemBrowserOpens(LOCAL_HOST_ID)).toBe(true);
    expect(systemBrowserOpens(REMOTE)).toBe(false);
  });

  it("on the host the Shelf shows: the in-app tab bound to it, nothing in the system browser, no toast", async () => {
    shownHost = REMOTE;
    sideOpen.mockReturnValue({ status: "opened" });
    await run(() => open(svc, REMOTE));
    expect(sideOpen).toHaveBeenCalledWith("browser.service", { url: "cutex:service/board/" }, expect.objectContaining({ binding: { kind: "host", hostId: REMOTE } }));
    expect(openExternal).not.toHaveBeenCalled();
    expect(toastOnScreen()).toBeNull();
  });

  it("on a host the Shelf does not show: the in-app tab bound to it, in the 公共区, without the focus (owner 2026-12-05); never its host URL, no toast", async () => {
    sideOpen.mockReturnValue({ status: "opened" });
    await run(() => open(svc, REMOTE));
    expect(sideOpen).toHaveBeenCalledWith("browser.service", { url: "cutex:service/board/" }, expect.objectContaining({ binding: { kind: "host", hostId: REMOTE }, focus: false }));
    expect(openService).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    expect(toastOnScreen()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it("the browser module is off (its host shown or not): the toast on screen, nothing in the system browser", async () => {
    sideOpen.mockReturnValue({ status: "unavailable", reason: "module-off" });
    await run(() => open(svc, REMOTE));
    const otherHost = toastOnScreen();
    expect(otherHost).toContain("看板");
    expect(otherHost).toContain("EVA");
    shownHost = REMOTE;
    await run(() => open(svc, REMOTE));
    expect(toastOnScreen()).toContain("看板");
    expect(openExternal).not.toHaveBeenCalled();
    // Not the composer notice (drawn only beside an open conversation).
    expect(notify).not.toHaveBeenCalled();
  });

  it("every fallback entry (home pin, ⌘K, the reveal card) goes through openServiceExternal: refused with the toast, false", async () => {
    let opened: boolean | undefined;
    await run(async () => {
      opened = await openServiceExternal({ slug: "board" }, REMOTE, "/a");
    });
    expect(opened).toBe(false);
    expect(toastOnScreen()).toContain("board");
    await run(() => open(svc, REMOTE, "/", { external: true }));
    expect(openService).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("the menu's 「在系统浏览器中打开」 is disabled with its reason; this machine's is not", () => {
    const row = (hostId: string) => (serviceMenu(svc, (k) => k, () => {}, undefined, hostId).filter(Boolean) as Exclude<MenuEntry, string | false>[])
      .find((e) => !!e && typeof e === "object" && "label" in e && e.label === "services.openExternal") as { disabled?: boolean; title?: string };
    expect(row(REMOTE)).toMatchObject({ disabled: true, title: "services.remote.noSystemBrowser" });
    expect(row(LOCAL_HOST_ID)?.disabled).toBeFalsy();
  });
});

describe("this machine's service", () => {
  it("says the system browser opened only after the launcher resolves", async () => {
    sideOpen.mockReturnValue({ status: "unavailable", reason: "module-off" });
    let finish!: () => void;
    openExternal.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    const opening = open(svc, LOCAL_HOST_ID);
    await run(async () => { await Promise.resolve(); });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(useShelfToast.getState().toast).toBeNull();
    await run(async () => { finish(); await opening; });
    expect(toastOnScreen()).toContain("看板");
  });

  it("shows the safe reason instead of a success toast when the fallback launcher rejects", async () => {
    sideOpen.mockReturnValue({ status: "unavailable", reason: "module-off" });
    openExternal.mockRejectedValueOnce(Error("Error invoking remote method 'shell:openExternal': Error: /private-fixture/browser"));
    await run(() => open(svc, LOCAL_HOST_ID).catch(reportServiceOpenFailure));
    expect(toastOnScreen()).toContain(translate("actionFailure.uncertain"));
    expect(toastOnScreen()).not.toMatch(/看板|private-fixture|remote method|shell:openExternal/);
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("hides the IPC diagnostic on browser-off fallback (newTab=%s)", async (newTab) => {
    sideOpen.mockReturnValue({ status: "unavailable", reason: "module-off" });
    openService.mockRejectedValueOnce(Error("Error invoking remote method 'daemon:invoke': Error: services_store_unavailable: /private-fixture/store.db locked"));
    const expected = serviceFailure(translate, Error("services_store_unavailable: unavailable"));
    expect(expected).toContain("services_store_unavailable");
    await run(async () => {
      await expect(open(svc, LOCAL_HOST_ID, "/", { newTab })).rejects.toMatchObject({ message: expected });
    });
    expect(openService).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
    expect(toastOnScreen()).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/private-fixture|store\.db|daemon:invoke|remote method/);
  });

  it("keeps a safe rejection for the system-browser menu when the shell fails after starting the service", async () => {
    openExternal.mockRejectedValueOnce(Error("Error invoking remote method 'shell:openExternal': Error: shell_error: launch C:\\private-fixture\\browser.exe failed"));
    await expect(open(svc, LOCAL_HOST_ID, "/", { external: true })).rejects.toMatchObject({ message: translate("actionFailure.uncertain") });
    expect(openService).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(sideOpen).not.toHaveBeenCalled();
  });

  it("does not expose a malformed base URL when resolving a deep link", async () => {
    openService.mockResolvedValueOnce({ localUrl: "/private-fixture/invalid", url: "" });
    await expect(openServiceExternal(svc, LOCAL_HOST_ID, "/details")).rejects.toMatchObject({ message: translate("actionFailure.uncertain") });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("preserves the localized service-not-found reason when the menu formats the rejection again", async () => {
    openService.mockRejectedValueOnce(Error("service_not_found: /private-fixture/store.db"));
    const failure: unknown = await openServiceExternal(svc, LOCAL_HOST_ID).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(serviceFailure(translate, failure)).toBe(translate("services.gone"));
    expect(String(failure)).not.toContain("private-fixture");
  });

  it("the system browser gets its loopback URL, as before; no toast", async () => {
    let opened: boolean | undefined;
    await run(async () => {
      opened = await openServiceExternal({ slug: "board" }, LOCAL_HOST_ID, "/x");
    });
    expect(opened).toBe(true);
    expect(openExternal).toHaveBeenCalledWith("http://127.0.0.1:26180/x");
    expect(toastOnScreen()).toBeNull();
  });
});
