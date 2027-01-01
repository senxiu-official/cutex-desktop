// @vitest-environment jsdom
// Owner 2026-12-05 (「二次确认太过分」): removing / revoking / claiming a list entry acts at once and offers 撤销
// (lib/undoToast offerUndo) that writes the entry back. One regression per site: CORS origin, 外部智能体 grant,
// 互通 pair, registered-MCP grant, peer address, service claim. The Director auto-reply right keeps
// its click-twice (Director 2026-12-05: its 撤销 could not restore the exact pre-click state). Granting stays confirmed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  offerUndo: vi.fn((_text: string, _undo: () => unknown) => {}),
  patchService: vi.fn(async (_slug: string, _patch: unknown) => ({})),
  data: null as unknown,
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo, deferWithUndo: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => ({ patchService: fx.patchService }), bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ t: actual.translate, locale: "en" }) };
});
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => fx.data }));
vi.mock("../src/renderer/src/lib/useArchivedAgents", () => ({ useArchivedAgents: () => {} }));
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));

import { ServiceClaimStrip } from "../src/renderer/src/components/ServiceClaimStrip";
import { SERVICES_PROJECT_SCOPE_FEATURE } from "../src/shared/servicesSettings";
import { translate } from "../src/renderer/src/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(to, start + from.length);
  return text.slice(start, end < 0 ? undefined : end);
};

describe("source: each removal acts at once and offers the inverse", () => {
  it("CORS origin 移除: RemoveButton; 撤销 patches the list as it was (null when it was the default)", () => {
    const body = between(src("components/settings/RemoteAccess.tsx"), "export function CorsSection", "\n}\n");
    expect(body).not.toMatch(/ArmedRemove/);
    expect(body).toContain('<RemoveButton title={t("remote.remove")}');
    expect(body).toContain("const before = view.corsIsDefault ? null : view.cors;");
    expect(body).toContain('if (ok) offerUndo(t("undoToast.removed", { name: origin }), () => patch({ managementCorsOrigins: before }))');
  });

  it("CORS: the listen-address row and the device-token revoke keep their confirmation", () => {
    const text = src("components/settings/RemoteAccess.tsx");
    expect(text).toContain('<ArmedRemove title={t("remote.remove")} disabled={busy} onRemove={onRemove} />');
    expect(text).toMatch(/<ArmedRemove label=\{t\("users\.revoke"\)\}/);
  });

  it("外部智能体 移除: RemoveButton; 撤销 patches the grants as they were", () => {
    const body = between(src("components/settings/SecuritySettings.tsx"), "function ProjectGrants", "\n}\n");
    expect(body).not.toMatch(/ArmedRemove/);
    expect(body).toContain('<RemoveButton title={t("security.external.remove")}');
    expect(body).toContain("patch({ externalAgents: removeGrant(grants, projectId, g.agent) }).then((ok) => { if (ok) offerUndo(");
    expect(body).toContain("() => patch({ externalAgents: grants })");
    // Granting still asks.
    expect(body).toContain("<SettingsRiskConfirmation");
  });

  it("互通 断开: RemoveButton; 撤销 patches the pairs as they were", () => {
    const body = between(src("components/settings/SecuritySettings.tsx"), "function LinksEditor", "\n}\n");
    expect(body).not.toMatch(/ArmedRemove/);
    expect(body).toContain('<RemoveButton title={t("security.links.remove")}');
    expect(body).toContain("const before = security.links;");
    expect(body).toContain("void patch({ links: removeLink(before, link) }).then((ok) => { if (ok) offerUndo(");
    expect(body).toContain("() => patch({ links: before })");
    expect(body).toContain("<SettingsRiskConfirmation");
  });

  it("registered MCP grant 撤销: RemoveButton; 撤销 writes the list back over the revision the revoke made", () => {
    const text = src("components/settings/RegisteredMcpSettings.tsx");
    const editor = between(text, "function GrantsEditor", "\n}\n");
    expect(editor).not.toMatch(/ArmedRemove/);
    expect(editor).toMatch(/<RemoveButton title=\{t\("codex-config\.registered\.revoke"\)\} label=\{t\("codex-config\.registered\.revoke"\)\} disabled=\{busy\} onRemove=\{\(\) => void revoke\(g,/);
    const revoke = between(editor, "const revoke = async", "\n  };");
    expect(revoke).toContain("const before = state.grants;");
    expect(revoke).toContain("const revision = await write(before.filter((x) => !same(x, grant)));");
    expect(revoke).toContain('if (revision !== null) offerUndo(t("undoToast.revoked", { name }), () => write(before, revision));');
    expect(editor).toContain("const r = await api.setRegisteredMcpGrants(next, revision);");
    expect(editor).toContain("if (r.ok) { onSaved(); return r.value.revision; }");
    // Deleting a service keeps its confirmation.
    expect(text).toMatch(/<ArmedRemove title=\{t\("codex-config\.registered\.delete"/);
  });

  it("peer address 移除: RemoveButton; 撤销 commits the addresses as they were, only after the host took the removal", () => {
    const text = src("modules/peers/PeerDetail.tsx");
    const editor = between(text, "function UrlsEditor", "\n}\n");
    expect(editor).not.toMatch(/ArmedRemove/);
    expect(editor).toContain('<RemoveButton title={t("peers.detail.removeUrl", { url: u })}');
    expect(editor).toContain('void onCommit(urls.filter((x) => x !== u)).then((ok) => { if (ok) offerUndo(t("undoToast.removed", { name: u }), () => onCommit(urls)); })');
    expect(text).toContain("onCommit={(urls) => patch({ urls }, true)}");
    expect(text).toMatch(/if \(!next\) return false;[\s\S]{0,200}return true;\n  };/);
    // 删除互联 keeps its click-twice.
    expect(text).toContain("useArmed");
  });

  it("Director auto-reply 撤销: keeps ArmedRemove, no 撤销 toast", () => {
    const text = src("modules/personal-assistants/ContactsCard.tsx");
    const line = between(text, "function DirectorLine", "\n}\n");
    expect(text).not.toMatch(/RemoveButton/);
    // 撤销 on this card is 消息唤醒's 改回继承 only (2026-12-16), never the revoke.
    expect(text.match(/offerUndo\(/g)).toHaveLength(1);
    expect(between(text, "function inheritWith", "\n}\n")).toContain("offerUndo(");
    expect(line).not.toMatch(/offerUndo/);
    expect(line).toMatch(/<ArmedRemove label=\{t\("personal-assistants\.contacts\.revoke"\)\} armedLabel=\{t\("personal-assistants\.contacts\.revokeArmed"\)\}/);
  });

  it("service claim: plain buttons, no ArmedButton; 撤销 restores each claimed service's scope", () => {
    const text = src("components/ServiceClaimStrip.tsx");
    expect(text).not.toMatch(/ArmedButton|useArmed/);
    expect(text).toContain('offerUndo(t("undoToast.claimedN", { n: claimed.length })');
    expect(text).toContain('scopePatch({ ownerScope: "project", projectId }, scope)');
  });
});

describe("service claim behaviour", () => {
  let host: HTMLDivElement;
  let root: Root;
  const service = (slug: string) => ({ slug, displayName: slug.toUpperCase(), projectId: "p1", ownerScope: "session", ownerCutexSessionId: null, archived: false });
  beforeEach(() => {
    fx.offerUndo.mockClear();
    fx.patchService.mockReset();
    fx.patchService.mockImplementation(async () => ({}));
    fx.data = {
      features: new Set([SERVICES_PROJECT_SCOPE_FEATURE]),
      services: [service("s1"), service("s2")],
      sidebar: { active: [], retired: [], hostRows: {}, projects: { projects: [{ project_id: "p1", director_cutex_session_id: "dir" }] } },
    };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;

  it("认领到项目 claims on the first click; 撤销 turns it back into a session service", async () => {
    act(() => root.render(h(ServiceClaimStrip, { hostId: "local", projectId: "p1" })));
    await act(async () => button("service-claim-s1").click());
    await flush();
    expect(fx.patchService).toHaveBeenCalledExactlyOnceWith("s1", { ownerScope: "project" });
    expect(host.querySelector("[data-armed]")).toBeNull();
    expect(fx.offerUndo).toHaveBeenCalledOnce();
    const [text, undo] = fx.offerUndo.mock.calls[0]!;
    expect(text).toBe(translate("undoToast.claimedN", { n: 1 }));
    await act(async () => void (await undo()));
    expect(fx.patchService).toHaveBeenLastCalledWith("s1", { ownerScope: "session" });
  });

  it("全部认领 claims all at once; 撤销 counts and restores only the ones that went through", async () => {
    fx.patchService.mockImplementation(async (slug: string) => { if (slug === "s2") throw new Error("refused"); return {}; });
    act(() => root.render(h(ServiceClaimStrip, { hostId: "local", projectId: "p1" })));
    await act(async () => button("service-claim-all").click());
    await flush();
    expect(fx.patchService.mock.calls.map((c) => c[0])).toEqual(["s1", "s2"]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("refused");
    const [text, undo] = fx.offerUndo.mock.calls[0]!;
    expect(text).toBe(translate("undoToast.claimedN", { n: 1 }));
    fx.patchService.mockClear();
    await act(async () => void (await undo()));
    expect(fx.patchService.mock.calls).toEqual([["s1", { ownerScope: "session" }]]);
  });

  it("nothing claimed, no 撤销", async () => {
    fx.patchService.mockImplementation(async () => { throw new Error("refused"); });
    act(() => root.render(h(ServiceClaimStrip, { hostId: "local", projectId: "p1" })));
    await act(async () => button("service-claim-s1").click());
    await flush();
    expect(fx.offerUndo).not.toHaveBeenCalled();
  });

  it("a refused 撤销 throws, so offerUndo shows its failure toast", async () => {
    act(() => root.render(h(ServiceClaimStrip, { hostId: "local", projectId: "p1" })));
    await act(async () => button("service-claim-s1").click());
    await flush();
    const [, undo] = fx.offerUndo.mock.calls[0]!;
    fx.patchService.mockImplementation(async () => { throw new Error("gone"); });
    await expect(Promise.resolve().then(undo)).rejects.toThrow("gone");
  });
});
