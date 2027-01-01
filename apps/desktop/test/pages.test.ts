// Page routing (docs/desktop-modules.md §3.2 / §7, step 3): MainView = conversation | page,
// services.ui.openPage / closePage / openSettings, settings params, host switch.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { useApp, profilePageOf, pageOf, SETTINGS_PAGE, DRAFT_CHAT_PAGE } = await import("../src/renderer/src/store");
const { services } = await import("../src/renderer/src/modules/app");
const { settingsTab } = await import("../src/renderer/src/lib/settingsNav");
const { useSettingsShelf } = await import("../src/renderer/src/lib/settingsShelf");

describe("openPage routing", () => {
  it("openPage shows a main.page with its params; closePage goes back to the conversation", () => {
    services.ui.openPage("jobs.page", { agent: "cutex.a", scope: "done" });
    expect(useApp.getState().view).toEqual({ kind: "page", page: "jobs.page", params: { agent: "cutex.a", scope: "done" } });
    expect(pageOf(useApp.getState().view)).toBe("jobs.page");
    services.ui.openPage("projects.page");
    expect(useApp.getState().view).toEqual({ kind: "page", page: "projects.page", params: {} });
    services.ui.closePage();
    expect(useApp.getState().view).toEqual({ kind: "conversation" });
    expect(pageOf(useApp.getState().view)).toBeNull();
  });

  it("openSettings opens the Settings Shelf beside the view (owner 2026-10-21); Profiles sub-pages travel as params", () => {
    services.ui.openPage("projects.page");
    services.ui.openSettings("about");
    // The view stays (the real UI beside the Settings Shelf).
    expect(useApp.getState().view).toEqual({ kind: "page", page: "projects.page", params: {} });
    expect(useSettingsShelf.getState()).toMatchObject({ open: true, params: { tab: "about" } });
    services.ui.closePage();
    services.ui.openSettings("profiles", { profile: "work" });
    expect(profilePageOf(useSettingsShelf.getState().params)).toEqual({ kind: "profile", name: "work" });
    services.ui.openSettings("profiles", { create: true });
    expect(profilePageOf(useSettingsShelf.getState().params)).toEqual({ kind: "new" });
    // A profile focus on another tab is not a sub-page.
    services.ui.openSettings("general", { profile: "work" });
    expect(profilePageOf(useSettingsShelf.getState().params)).toBeUndefined();
    expect(settingsTab({})).toBe("general");
    // openPage("shell.settings") (a breadcrumb, a module) lands in the Settings Shelf too.
    services.ui.openPage(SETTINGS_PAGE, { tab: "sidebar" });
    expect(useApp.getState().view).toEqual({ kind: "conversation" });
    expect(useSettingsShelf.getState().params).toEqual({ tab: "sidebar" });
    // A deep link: the page and the card to scroll to.
    services.ui.openSettings("hosts", { anchor: "host-groups" });
    expect(useSettingsShelf.getState().params).toEqual({ tab: "hosts" });
    expect(useApp.getState().settingsFocus).toEqual({ anchor: "host-groups" });
  });

  it("接入 / 用户 links land on the host page (owner 2026-11-07); 互联 on 协作 (owner 2026-12-16)", () => {
    for (const tab of ["remote", "users"]) expect(settingsTab({ tab })).toBe("access");
    expect(settingsTab({ tab: "peers" })).toBe("collab");
    expect(settingsTab({ tab: "access", sub: "peers" })).toBe("collab");
    expect(settingsTab({ tab: "access" })).toBe("access");
    expect(settingsTab({ tab: "hosts" })).toBe("hosts");
  });

  it("newQuickChat opens the draft page", async () => {
    await useApp.getState().newQuickChat();
    expect(pageOf(useApp.getState().view)).toBe(DRAFT_CHAT_PAGE);
  });
});
