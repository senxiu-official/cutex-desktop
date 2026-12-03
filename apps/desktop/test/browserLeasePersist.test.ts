// Owner 2026-12-02: browser grants last across turns, the owner's own input never pauses the agent, and a write on an
// owner-pool tab that is not on screen asks the owner to show it (「显示这个标签」).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserTabView } from "../src/shared/browser";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { browserErrorKey } from "../src/renderer/src/modules/browser/browserState";
import { browserToolView } from "../src/renderer/src/modules/browser/browserTimeline";
import { agentHeldTabs, agentTabAskingShow } from "../src/renderer/src/modules/browser/heldTabs";
import { onBrowserTabShow, resetBrowserTabShowForTests, setBrowserTabRevealer, showBrowserTab, takePendingBrowserTabShow } from "../src/renderer/src/modules/browser/showTab";
import { zhCN } from "../src/renderer/src/modules/browser/i18n";
import { en } from "../src/renderer/src/modules/browser/i18n.en";

const refused = (code: string, details?: Record<string, unknown>): RawItem => ({ id: "item-1", type: "mcpToolCall", server: "cutex", tool: "browser_act",
  status: "failed", arguments: { title: "Type the reply", action: { kind: "fill", text: "secret" } },
  result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code, message: code, details } }) }] } });

function view(tabKey: string, extra: Partial<BrowserTabView> = {}): BrowserTabView {
  return { hostId: "h", tabKey, guestId: `g-${tabKey}`, pageGeneration: 1, status: "attached", loading: false, canGoBack: false, canGoForward: false,
    url: `https://${tabKey}.example/`, title: tabKey, ...extra } as BrowserTabView;
}
const lease = (sessionId: string) => ({ leaseId: `l-${sessionId}`, sessionId, agentName: sessionId, state: "active" as const, origin: "owner" as const });

describe("「显示这个标签」 in the message record", () => {
  it("marks a focus / visibility refusal that asked the owner, and nothing else", () => {
    expect(browserToolView(refused("unsupported_operation", { reason: "owner_asked_to_show" }))).toMatchObject({ state: "failed", errorCode: "unsupported_operation", askedToShow: true });
    expect(browserToolView(refused("target_hidden", { reason: "owner_asked_to_show" }))?.askedToShow).toBe(true);
    expect(browserToolView(refused("target_hidden"))?.askedToShow).toBe(false);
    expect(browserToolView(refused("target_hidden", { reason: "relay_inflight_limit" }))?.askedToShow).toBe(false);
    // The word only counts on the two refusals it belongs to.
    expect(browserToolView(refused("stale_ref", { reason: "owner_asked_to_show" }))?.askedToShow).toBe(false);
  });
  it("marks a write that moved the tab into the background carrier (owner 2026-12-02)", () => {
    expect(browserToolView(refused("busy", { reason: "moving_to_background" }))).toMatchObject({ state: "failed", movingToBackground: true, askedToShow: false });
    expect(browserToolView(refused("busy", { reason: "relay_inflight_limit" }))?.movingToBackground).toBe(false);
    expect(browserToolView(refused("target_hidden", { reason: "moving_to_background" }))?.movingToBackground).toBe(false);
  });
  it("has the owner-facing words in both languages", () => {
    expect(zhCN["browser.ownerNotice.showOpen"]).toBe("显示这个标签");
    expect(en["browser.ownerNotice.showOpen"]).toBe("Show this tab");
    expect(zhCN["browser.ownerCapture"]).not.toMatch(/重新读取/);
    expect(en["browser.ownerCapture"]).not.toMatch(/reads the page again/);
  });
});

describe("grants across turns", () => {
  it("an older cutex's turn-end revocation reads as such; other revocations as before", () => {
    expect(browserErrorKey("lease_ended_turn_end")).toBe("browser.error.turnEnded");
    expect(browserErrorKey("lease_revoked")).toBe("browser.error.revoked");
    expect(zhCN["browser.error.turnEnded"]).toMatch(/旧版/);
  });
  it("lists the tabs one agent holds on one host, and the one asking to be shown", () => {
    const views = [
      view("b", { lease: lease("pa") }),
      view("a", { lease: lease("pa"), ownerNotices: [{ id: "n1", kind: "show", url: "https://a.example/", detail: "pa" }] }),
      view("c", { lease: lease("other") }),
      view("d", { hostId: "h2", lease: lease("pa") }),
      view("e", { lease: lease("pa"), status: "closed" }),
      view("f"),
    ];
    expect(agentHeldTabs("h", "pa", views).map(item => item.tabKey)).toEqual(["a", "b"]);
    expect(agentTabAskingShow("h", "pa", views)?.tabKey).toBe("a");
    expect(agentTabAskingShow("h", "other", views)).toBeNull();
  });
});

describe("showBrowserTab", () => {
  afterEach(() => resetBrowserTabShowForTests());
  it("reveals the tab and hands the focus step to its body; a closed tab is refused", () => {
    const reveal = vi.fn((_: string, tabKey: string) => tabKey === "open");
    setBrowserTabRevealer(reveal);
    const body = vi.fn((hostId: string, tabKey: string) => hostId === "h" && tabKey === "open");
    const off = onBrowserTabShow(body);
    expect(showBrowserTab("h", "gone")).toBe(false);
    expect(body).not.toHaveBeenCalled();
    expect(showBrowserTab("h", "open")).toBe(true);
    expect(body).toHaveBeenCalledWith("h", "open");
    expect(takePendingBrowserTabShow("h", "open")).toBe(false);
    off();
  });
  it("keeps the request briefly for a body that mounts on reveal", () => {
    setBrowserTabRevealer(() => true);
    expect(showBrowserTab("h", "held", 1000)).toBe(true);
    expect(takePendingBrowserTabShow("h", "held", 2000)).toBe(true);
    expect(takePendingBrowserTabShow("h", "held", 2000)).toBe(false);
    showBrowserTab("h", "held", 1000);
    expect(takePendingBrowserTabShow("h", "held", 1000 + 60_000)).toBe(false);
  });
  it("does nothing once the runtime is gone", () => {
    const off = setBrowserTabRevealer(() => true);
    off();
    expect(showBrowserTab("h", "open")).toBe(false);
  });
});
