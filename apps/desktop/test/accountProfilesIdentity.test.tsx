// @vitest-environment jsdom
// Claude / Kimi accounts (docs/ui/identity.md B3): a Profile bound to an account is named with its own avatar, looked up
// by its id on the account's host; the button still opens that Profile's editor.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ openSettings: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({ ...(await importOriginal<object>()), useTargetHostId: () => "remote", useTargetApi: () => ({}) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openSettings: env.openSettings } } }));
vi.mock("../src/renderer/src/components/EntityIcon", () => ({
  EntityIcon: ({ entity }: { entity: { kind: string; ref?: string; hostId?: string } }) => h("span", { "data-icon": `${entity.kind}|${entity.hostId}|${entity.ref}` }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Claude = await import("../src/renderer/src/modules/claude-accounts/ClaudeAccountsSection");
const Kimi = await import("../src/renderer/src/modules/kimi-accounts/KimiAccountsSection");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); env.openSettings.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const account = { profiles: [{ id: "uuid-1", name: "work" }, { id: "uuid-2", name: "night" }], sessions: { active: 0, online: 0 } } as never;

it.each([["Claude", Claude.UsedBy as (p: { account: never }) => unknown], ["Kimi", Kimi.UsedBy as (p: { account: never }) => unknown]] as const)("%s: each bound Profile shows its own avatar (by id, on the account's host) and opens its editor", (_name, UsedBy) => {
  act(() => root.render(h(UsedBy as never, { account })));
  const buttons = [...host.querySelectorAll<HTMLButtonElement>("[data-account-profile]")];
  expect(buttons.map((b) => [b.dataset.accountProfile, b.querySelector("[data-icon]")?.getAttribute("data-icon"), b.textContent])).toEqual([
    ["uuid-1", "profile|remote|uuid-1", "work"],
    ["uuid-2", "profile|remote|uuid-2", "night"],
  ]);
  act(() => buttons[1]!.click());
  expect(env.openSettings).toHaveBeenCalledWith("profiles", { profile: "night" });
});
