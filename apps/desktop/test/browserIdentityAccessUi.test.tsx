// @vitest-environment jsdom
// r308: a personal assistant's 权限 → 浏览器身份 lists its own identity first and ticks the owner identities it may use;
// ticking edits that identity's 谁可以用 (none → chosen with it; 所有助理 can't be unticked here). The identity page's
// 谁可以用 saves the whole access at the shown revision. Against the browser module's in-memory mock bridge.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }), translate: (key: string) => key }));

const { mockBrowserIdentities } = await import("../src/renderer/src/modules/browser/mock");
const { AssistantBrowserIdentities } = await import("../src/renderer/src/components/AssistantBrowserIdentities");
const { IdentityAccessSection } = await import("../src/renderer/src/modules/browser/IdentityAccess");
const { useBrowserAccess } = await import("../src/renderer/src/lib/browserIdentityAccess");

const LIFE = "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let ids: ReturnType<typeof mockBrowserIdentities>;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  ids = mockBrowserIdentities();
  (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
  useBrowserAccess.setState({ supported: false, identities: null, agents: null });
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities; });

describe("个人助理 → 权限 → 浏览器身份", () => {
  it("its own identity first; the identities open to it ticked; ticking one adds it to that identity's chosen", async () => {
    await act(async () => root.render(h(AssistantBrowserIdentities, { hostId: "local", assistantId: LIFE })));
    await flush();
    const rows = [...div.querySelectorAll("[data-pa-browser-identity]")];
    expect(rows.map((r) => r.getAttribute("data-pa-browser-identity"))).toEqual(["default", "1a2b3c4d", "5e6f7a8b", "legacy-agent"]);
    expect(div.querySelector('[data-pa-browser-identity="1a2b3c4d"]')!.hasAttribute("data-on")).toBe(true);
    expect(div.querySelector('[data-pa-browser-identity="5e6f7a8b"]')!.hasAttribute("data-on")).toBe(false);
    const school = div.querySelector('[data-pa-browser-identity="5e6f7a8b"] [role="checkbox"]') as HTMLButtonElement;
    await act(async () => school.click());
    await flush();
    const after = (await ids.state()).identities.find((v) => v.id === "5e6f7a8b") as unknown as { access: { assistants: string; chosen: unknown[] } };
    expect(after.access).toMatchObject({ assistants: "chosen", chosen: [{ hostId: "local", assistantId: LIFE }] });
    expect(div.querySelector('[data-pa-browser-identity="5e6f7a8b"]')!.hasAttribute("data-on")).toBe(true);
  });

  it("shows nothing on a main without identity access", async () => {
    const { setAccess: _drop, ...old } = ids;
    (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = old;
    await act(async () => root.render(h(AssistantBrowserIdentities, { hostId: "local", assistantId: LIFE })));
    await flush();
    expect(div.innerHTML).toBe("");
  });
});

describe("设置 → 浏览器身份 → 谁可以用", () => {
  it("saves the whole access at the identity's revision", async () => {
    const work = (await ids.state()).identities.find((v) => v.id === "1a2b3c4d")!;
    await act(async () => root.render(h(IdentityAccessSection, { identity: work as never })));
    const directors = [...div.querySelectorAll('[role="checkbox"]')].find((b) => b.getAttribute("aria-label") === "browser.access.directors") as HTMLButtonElement;
    await act(async () => directors.click());
    await flush();
    const saved = (await ids.state()).identities.find((v) => v.id === "1a2b3c4d") as unknown as { revision: number; access: Record<string, unknown> };
    expect(saved.revision).toBe(work.revision + 1);
    expect(saved.access).toMatchObject({ assistants: "chosen", directors: true, confirmSends: true });
  });

  it("the assistants choice is its own labelled group; the Directors switch stays apart (copy audit B, bugs §5)", async () => {
    const work = (await ids.state()).identities.find((v) => v.id === "1a2b3c4d")!;
    await act(async () => root.render(h(IdentityAccessSection, { identity: work as never })));
    const group = div.querySelector("[role=group][aria-labelledby]")!;
    expect(div.querySelector("#" + group.getAttribute("aria-labelledby"))!.textContent).toBe("browser.access.assistants");
    expect(group.querySelector("[aria-label=\"browser.access.directors\"]")).toBeNull();
  });

  it("a refused save says not saved; a save whose outcome is unknown says unconfirmed and reads the identity again (bugs §24)", async () => {
    const work = (await ids.state()).identities.find((v) => v.id === "1a2b3c4d")!;
    const state = vi.spyOn(ids, "state");
    const access = ids as unknown as { setAccess: (...args: unknown[]) => Promise<unknown> };
    const setAccess = vi.spyOn(access, "setAccess").mockRejectedValueOnce(new Error("permission_denied"));
    await act(async () => root.render(h(IdentityAccessSection, { identity: work as never })));
    const directors = () => [...div.querySelectorAll("[role=\"checkbox\"]")].find((b) => b.getAttribute("aria-label") === "browser.access.directors") as HTMLButtonElement;
    await act(async () => directors().click());
    await flush();
    expect(div.querySelector("[data-identity-access-error]")!.textContent).toBe("browser.access.saveFailed");
    state.mockClear();
    setAccess.mockRejectedValueOnce(new Error("outcome_unknown"));
    await act(async () => directors().click());
    await flush();
    expect(div.querySelector("[data-identity-access-error]")!.textContent).toBe("browser.access.saveUnconfirmed");
    expect(state).toHaveBeenCalled();
  });

  it("the list row: no assistant access never hides the Directors' (仅本人 only when neither)", async () => {
    const { IdentityAccessSummary } = await import("../src/renderer/src/modules/browser/IdentityAccess");
    const work = (await ids.state()).identities.find((v) => v.id === "1a2b3c4d") as unknown as { access: Record<string, unknown> };
    const view = (access: Record<string, unknown>) => ({ ...work, access: { ...work.access, ...access } }) as never;
    await act(async () => root.render(h(IdentityAccessSummary, { view: view({ assistants: "none", chosen: [], directors: true }) })));
    expect(div.textContent).toBe("browser.access.summary.directors");
    await act(async () => root.render(h(IdentityAccessSummary, { view: view({ assistants: "none", chosen: [], directors: false }) })));
    expect(div.textContent).toBe("browser.access.summary.none");
    await act(async () => root.render(h(IdentityAccessSummary, { view: view({ assistants: "all", directors: true }) })));
    expect(div.textContent).toBe("browser.access.summary.all · browser.access.summary.directors");
  });
});

describe("设置 → 浏览器 → 发送记录", () => {
  it("lists what 发送前问我 did not hold, newest first, only on a browser-identities-v1 host", async () => {
    const { BrowserSendAuditSection } = await import("../src/renderer/src/modules/browser/SendAudit");
    const w = window as { __cutexPreviewBrowserSendAudit?: unknown };
    w.__cutexPreviewBrowserSendAudit = [
      { at: "2026-12-01T01:00:00.000Z", sessionId: "s", agentName: "小爱", identityName: "工作邮箱", origin: "https://mail.example.com", path: "/old", method: "POST" },
      { at: "2026-12-01T02:00:00.000Z", sessionId: "s", agentName: "小爱", identityName: "工作邮箱", origin: "https://mail.example.com", path: "/new", method: "PUT" },
    ];
    // An older host (no identitiesV1): nothing.
    await act(async () => root.render(h(BrowserSendAuditSection)));
    await flush();
    expect(div.querySelector("[data-browser-send-audit]")).toBeNull();
    act(() => root.unmount());
    history.replaceState(null, "", "/?browserIdentitiesV1");
    root = createRoot(div);
    await act(async () => root.render(h(BrowserSendAuditSection)));
    await flush();
    const list = div.querySelector("[data-browser-send-audit]")!;
    expect(list.getAttribute("data-browser-send-audit")).toBe("2");
    expect(list.textContent!.indexOf("/new")).toBeLessThan(list.textContent!.indexOf("/old"));
    history.replaceState(null, "", "/");
    delete w.__cutexPreviewBrowserSendAudit;
  });
});
