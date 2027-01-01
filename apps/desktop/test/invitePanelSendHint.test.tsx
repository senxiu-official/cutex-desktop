// @vitest-environment jsdom
// bugs §10: the invite's 能发消息 hint says what sending covers on this host — with users-p2-access also images and
// delegation commands — reusing the grant editor's words, so the inviter does not under-read the permission.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { USERS_P2_ACCESS_FEATURE } from "../src/shared/users";
const fx = vi.hoisted(() => ({ features: new Set<string>() }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetApi: () => ({}), useTargetSidebar: () => null, useTargetFeatures: () => fx.features, useTargetHostId: () => "local" }));
vi.mock("../src/renderer/src/lib/settingsDrafts", () => ({ useSettingsCard: () => ({ touch: () => {}, done: () => {} }) }));
const { InvitePanel } = await import("../src/renderer/src/components/settings/InvitePanel");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let unmount = () => {};
afterEach(() => { unmount(); document.body.innerHTML = ""; });
function render() {
  const node = document.createElement("div"); document.body.append(node); const root = createRoot(node);
  act(() => root.render(h(InvitePanel, { users: [], busy: false, onCode: async () => {} })));
  unmount = () => act(() => root.unmount());
  return node.textContent ?? "";
}
describe("invite send hint by host capability", () => {
  it("a host without users-p2-access: messages, interrupts and answers", () => {
    fx.features = new Set();
    const text = render();
    expect(text).toContain("users.grant.sendHint");
    expect(text).not.toContain("users.grant.sendHintP2");
    expect(text).not.toContain("users.invite.talkHint");
  });
  it("a host with users-p2-access: also images and delegation commands", () => {
    fx.features = new Set([USERS_P2_ACCESS_FEATURE]);
    expect(render()).toContain("users.grant.sendHintP2");
  });
});
