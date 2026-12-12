// @vitest-environment jsdom
// Members' 职责 in the app (cutex project-member-scope-v1, owner 2026-12-05): read from cutex by project + session,
// shown by the name in the conversation header and under it on the members list, edited by the owner (empty clears),
// never shown or offered on a host without the capability or to a non-owner connection.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  features: new Set<string>(),
  sidebar: null as any,
  rows: [] as { projectId: string; sessionId: string; scope: string | null }[],
  api: { memberScopes: vi.fn(), memberScopeSet: vi.fn() },
  prompt: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);
  return { useI18n: () => ({ t }), translate: t };
});
vi.mock("../src/renderer/src/store", () => {
  const state = { notify: fx.notify };
  return {
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state, subscribe: () => () => {} }),
    featuresOf: () => fx.features,
    sidebarOf: () => fx.sidebar,
  };
});
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => fx.api }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ promptDialog: fx.prompt }));
vi.mock("../src/renderer/src/lib/hostSwitch", () => ({ captureHostAction: () => () => true }));

import { editMemberScope, memberScopeErrorText, memberScopeOf, refreshMemberScopes, useMemberScopes } from "../src/renderer/src/lib/memberScopes";
import { HeaderMemberScope, MemberScopeLine } from "../src/renderer/src/components/MemberScope";
import { memberScopeMenuItem } from "../src/renderer/src/lib/memberScopeMenu";
import { MEMBER_SCOPE_FEATURE } from "../src/shared/memberScope";
import { RESTRICTED_FEATURE } from "../src/shared/users";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); };
const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

beforeEach(() => {
  fx.features = new Set([MEMBER_SCOPE_FEATURE]);
  fx.sidebar = {
    hostRows: { alden: { projectId: "desktop" }, lead: { projectId: "desktop" }, gone: { projectId: "desktop" }, loose: { projectId: null }, old: { projectId: "archived" } },
    active: [{ cutexSessionId: "alden" }, { cutexSessionId: "lead" }, { cutexSessionId: "old" }, { cutexSessionId: "gone", lifecycle: "retired" }],
    projects: { projects: [{ project_id: "desktop", lifecycle: "active" }, { project_id: "archived", lifecycle: "archived" }] },
  };
  fx.rows = [{ projectId: "desktop", sessionId: "alden", scope: "cutex 构建与协议类型生成" }, { projectId: "other", sessionId: "alden", scope: "别的项目" }];
  fx.api.memberScopes.mockReset().mockImplementation(async () => ({ members: fx.rows.filter((r) => r.scope) }));
  fx.api.memberScopeSet.mockReset().mockImplementation(async (projectId: string, sessionId: string, scope: string | null) => {
    fx.rows = [...fx.rows.filter((r) => !(r.projectId === projectId && r.sessionId === sessionId)), { projectId, sessionId, scope }];
    return { projectId, sessionId, scope };
  });
  fx.prompt.mockReset();
  fx.notify.mockReset();
  useMemberScopes.setState({ byHost: {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("reading", () => {
  it("indexes the host's list by project + persistent session", async () => {
    await refreshMemberScopes("local");
    expect(memberScopeOf("local", "desktop", "alden")).toBe("cutex 构建与协议类型生成");
    expect(memberScopeOf("local", "other", "alden")).toBe("别的项目");
    expect(memberScopeOf("local", "desktop", "lead")).toBeNull();
    expect(memberScopeOf("other-host", "desktop", "alden")).toBeNull();
  });

  it("a host without the capability, or a non-owner connection, is never asked", async () => {
    fx.features = new Set();
    await refreshMemberScopes("local");
    fx.features = new Set([MEMBER_SCOPE_FEATURE, RESTRICTED_FEATURE]);
    await refreshMemberScopes("local");
    expect(fx.api.memberScopes).not.toHaveBeenCalled();
  });

  it("a failed read keeps what was shown", async () => {
    await refreshMemberScopes("local");
    fx.api.memberScopes.mockRejectedValueOnce(new Error("offline"));
    await refreshMemberScopes("local");
    expect(memberScopeOf("local", "desktop", "alden")).toBe("cutex 构建与协议类型生成");
  });
});

describe("header and members list", () => {
  it("the header shows the scope (full text and the edit hint on hover); left-click edits it", async () => {
    act(() => root.render(h(HeaderMemberScope, { hostId: "local", projectId: "desktop", sessionId: "alden", name: "Alden" })));
    await flush();
    const el = host.querySelector<HTMLElement>("[data-conv-item=scope]")!;
    expect(el.textContent).toBe("cutex 构建与协议类型生成");
    expect(el.getAttribute("data-tip")).toBe(`${t("memberScope.tip", { scope: "cutex 构建与协议类型生成" })}\n${t("memberScope.editTip")}`);
    fx.prompt.mockResolvedValueOnce("  发布套件  ");
    await act(async () => { el.click(); });
    await flush();
    expect(fx.prompt).toHaveBeenCalledWith(t("memberScope.dialogTitle", { name: "Alden" }), "cutex 构建与协议类型生成", expect.objectContaining({ maxLength: 80 }));
    expect(fx.api.memberScopeSet).toHaveBeenCalledWith("desktop", "alden", "发布套件");
    expect(host.querySelector("[data-conv-item=scope]")?.textContent).toBe("发布套件");
  });

  it("nothing is drawn for a member without one, outside a project, or on a host without the capability", async () => {
    act(() => root.render(h("div", null,
      h(HeaderMemberScope, { hostId: "local", projectId: "desktop", sessionId: "lead", name: "Lead" }),
      h(HeaderMemberScope, { hostId: "local", projectId: null, sessionId: "alden", name: "Alden" }),
      h(MemberScopeLine, { hostId: "local", projectId: "desktop", sessionId: "lead", name: "Lead" }),
    )));
    await flush();
    expect(host.querySelector("[data-conv-item=scope], [data-member-scope]")).toBeNull();
    fx.features = new Set();
    useMemberScopes.setState({ byHost: { local: { scopes: { "desktop\nalden": "x" }, readAt: Date.now() } } });
    act(() => root.render(h(HeaderMemberScope, { hostId: "local", projectId: "desktop", sessionId: "alden", name: "Alden" })));
    await flush();
    expect(host.querySelector("[data-conv-item=scope]")).toBeNull();
  });

  it("the members list line carries the scope; a click edits it without opening the row", async () => {
    const open = vi.fn();
    act(() => root.render(h("div", { onClick: open }, h(MemberScopeLine, { hostId: "local", projectId: "desktop", sessionId: "alden", name: "Alden" }))));
    await flush();
    const line = host.querySelector<HTMLElement>("[data-member-scope]")!;
    expect(line.textContent).toBe("cutex 构建与协议类型生成");
    fx.prompt.mockResolvedValueOnce(null);
    await act(async () => { line.click(); });
    expect(fx.prompt).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(fx.api.memberScopeSet).not.toHaveBeenCalled();
  });
});

describe("editing", () => {
  it("reads cutex first, so the editor never starts blank and an unchanged save sends nothing", async () => {
    fx.prompt.mockResolvedValueOnce("cutex 构建与协议类型生成");
    await editMemberScope("local", "desktop", "alden", "Alden");
    expect(fx.api.memberScopes).toHaveBeenCalledTimes(1);
    expect(fx.prompt.mock.calls[0]![1]).toBe("cutex 构建与协议类型生成");
    expect(fx.api.memberScopeSet).not.toHaveBeenCalled();
  });

  it("an emptied editor clears the scope", async () => {
    fx.prompt.mockResolvedValueOnce("   ");
    await editMemberScope("local", "desktop", "alden", "Alden");
    expect(fx.api.memberScopeSet).toHaveBeenCalledWith("desktop", "alden", null);
    expect(memberScopeOf("local", "desktop", "alden")).toBeNull();
  });

  it("a refusal goes to a toast; an unreadable list opens no editor", async () => {
    fx.prompt.mockResolvedValueOnce("新的");
    fx.api.memberScopeSet.mockRejectedValueOnce(new Error("Error invoking remote method 'cutex-desktop:invoke': Error: member_not_found: the member left"));
    await editMemberScope("local", "desktop", "alden", "Alden");
    expect(fx.notify).toHaveBeenCalledWith(t("memberScope.saveFailed", { error: t("memberScope.errorNotMember") }), "error");
    useMemberScopes.setState({ byHost: {} });
    fx.api.memberScopes.mockRejectedValueOnce(new Error("offline"));
    fx.prompt.mockClear();
    await editMemberScope("local", "desktop", "alden", "Alden");
    expect(fx.prompt).not.toHaveBeenCalled();
    expect(fx.notify).toHaveBeenLastCalledWith(t("memberScope.readFailed"), "error");
  });
});

describe("refusals in plain words", () => {
  it("invalid_scope and member_not_found are explained; other refusals keep the host's text", () => {
    const ipc = (m: string) => new Error(`Error invoking remote method 'cutex-desktop:invoke': Error: ${m}`);
    expect(memberScopeErrorText(ipc("invalid_scope: scope must be one line"))).toBe(t("memberScope.errorInvalid", { max: 80 }));
    expect(memberScopeErrorText(new Error("invalid_scope: too long"))).toBe(t("memberScope.errorInvalid", { max: 80 }));
    expect(memberScopeErrorText(ipc("member_not_found: remote session"))).toBe(t("memberScope.errorNotMember"));
    expect(memberScopeErrorText(new Error("permission_denied: owner only"))).toBe("permission_denied: owner only");
    expect(memberScopeErrorText(new Error("socket hang up"))).toBe("socket hang up");
    expect(memberScopeErrorText("weird")).toBe("weird");
  });

  it("the toast after a save cutex refused as invalid says why", async () => {
    fx.prompt.mockResolvedValueOnce("新的");
    fx.api.memberScopeSet.mockRejectedValueOnce(new Error("invalid_scope: bad text"));
    await editMemberScope("local", "desktop", "alden", "Alden");
    expect(fx.notify).toHaveBeenCalledWith(t("memberScope.saveFailed", { error: t("memberScope.errorInvalid", { max: 80 }) }), "error");
  });
});

describe("agent menu", () => {
  it("设置职责… / 编辑职责… for a live member of an active project, for the owner on a host that has it", async () => {
    await refreshMemberScopes("local");
    expect(memberScopeMenuItem("local", "alden", "Alden", t as never)?.label).toBe("memberScope.menuEdit");
    expect(memberScopeMenuItem("local", "lead", "Lead", t as never)?.label).toBe("memberScope.menuSet");
    expect(memberScopeMenuItem("local", "gone", "Gone", t as never)).toBeNull();
    expect(memberScopeMenuItem("local", "loose", "Loose", t as never)).toBeNull();
    expect(memberScopeMenuItem("local", "old", "Old", t as never)).toBeNull();
    fx.features = new Set([MEMBER_SCOPE_FEATURE, RESTRICTED_FEATURE]);
    expect(memberScopeMenuItem("local", "alden", "Alden", t as never)).toBeNull();
    fx.features = new Set();
    expect(memberScopeMenuItem("local", "alden", "Alden", t as never)).toBeNull();
  });
});
