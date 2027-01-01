// @vitest-environment jsdom
// lib/warmViews (owner 2026-12-05, delegation 936e02): which cached views a host reset keeps, which host changes drop
// them, why a switch misses the cache, the metadata-only miss record; and the dock of a stale view is read-only.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { HostView } from "../src/shared/hosts";
import { boundedAdd, cacheMiss, hostIdentityChanged, keptStale, sessionTag, viewCacheMissRecord } from "../src/renderer/src/lib/warmViews";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
const { InteractionDock } = await import("../src/renderer/src/components/InteractionDock");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = (over: Partial<HostView> = {}): HostView => ({ id: "ssh-t", kind: "ssh", label: "t", target: "remote", targets: ["remote", "remote-lan"], remotePort: 24270, cutexPath: "cutex", paired: true, lastConnectedAt: null, tokenId: "tok-1", connectAs: "owner", ...over });

describe("cacheMiss", () => {
  const loaded = { loading: false, error: null };
  const none = { loadInFlight: false, evicted: false, hostReset: false };
  it("reuses a loaded view, and a loading one whose read is in flight", () => {
    expect(cacheMiss(loaded, none)).toBeNull();
    expect(cacheMiss({ loading: true, error: null }, { ...none, loadInFlight: true })).toBeNull();
  });
  it("names why it cannot", () => {
    expect(cacheMiss(undefined, none)).toBe("no-entry");
    expect(cacheMiss(undefined, { ...none, evicted: true })).toBe("evicted");
    expect(cacheMiss(undefined, { ...none, evicted: true, hostReset: true })).toBe("host-reset");
    expect(cacheMiss({ loading: false, error: "boom" }, none)).toBe("error");
    expect(cacheMiss({ loading: true, error: null }, none)).toBe("loading");
  });
});

describe("hostIdentityChanged: which host changes drop its cache (else a new epoch keeps it stale)", () => {
  it("keeps: same host, a new connection only", () => {
    expect(hostIdentityChanged(host(), host())).toBe(false);
    expect(hostIdentityChanged(host(), host({ label: "renamed", color: "#f00", lastConnectedAt: "2026-12-05T00:00:00Z" }))).toBe(false);
    expect(hostIdentityChanged(undefined, host())).toBe(false);
  });
  it("drops: removed, another token or role, another address or port", () => {
    expect(hostIdentityChanged(host(), undefined)).toBe(true);
    expect(hostIdentityChanged(host(), host({ tokenId: "tok-2" }))).toBe(true);
    expect(hostIdentityChanged(host(), host({ connectAs: "member" }))).toBe(true);
    expect(hostIdentityChanged(host(), host({ remotePort: 24271 }))).toBe(true);
    expect(hostIdentityChanged(host(), host({ targets: ["elsewhere"], target: "elsewhere" }))).toBe(true);
  });
});

describe("keptStale", () => {
  it("keeps loaded views of kept hosts, marked resyncing; drops loading / failed ones and dropped hosts'", () => {
    const sessions = {
      a: { loading: false, error: null, resyncing: false, n: 1 },
      b: { loading: true, error: null, resyncing: false, n: 2 },
      c: { loading: false, error: "x", resyncing: false, n: 3 },
      d: { loading: false, error: null, resyncing: false, n: 4 },
    };
    const { kept, dropped } = keptStale(sessions, ["a", "b", "c", "d", "missing"], (k) => k !== "d");
    expect(kept).toEqual({ a: { loading: false, error: null, resyncing: true, n: 1 } });
    expect(dropped.sort()).toEqual(["b", "c", "d"]);
  });
});

describe("the miss record", () => {
  it("is the reason, a short tag of the session id and the time; nothing else", () => {
    const r = viewCacheMissRecord("eva", "host-reset", Date.parse("2026-12-05T01:02:03Z"));
    expect(r).toEqual({ source: "view-cache-miss", reason: "host-reset", session: sessionTag("eva"), at: "2026-12-05T01:02:03.000Z" });
    expect(sessionTag("eva")).toMatch(/^[0-9a-f]{8}$/);
    expect(sessionTag("eva")).not.toBe(sessionTag("eve"));
  });
  it("bounded sets keep the newest", () => {
    const s = new Set<string>();
    boundedAdd(s, ["a", "b", "c"], 2);
    expect([...s]).toEqual(["b", "c"]);
  });
});

describe("the dock of a stale view", () => {
  it("shows the card read-only (inert, the 重新同步 note) and never replies", async () => {
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    const onReply = vi.fn();
    const pending = [{ id: 7, method: "item/commandExecution/requestApproval", params: { threadId: "th", turnId: "t1", itemId: "c1", command: "rm -rf build" } }];
    await act(async () => root.render(h(InteractionDock, { pending: pending as never, onReply, readOnly: true })));
    const dock = node.querySelector<HTMLElement>("[data-dock-stale]")!;
    expect(dock).not.toBeNull();
    expect(dock.hasAttribute("inert")).toBe(true);
    expect(node.querySelector("[data-dock-stale-note]")?.textContent).toBe("conversation.resync");
    for (const b of node.querySelectorAll("button")) b.click();
    expect(onReply).not.toHaveBeenCalled();
    await act(async () => root.render(h(InteractionDock, { pending: pending as never, onReply })));
    expect(node.querySelector("[data-dock-stale]")).toBeNull();
    await act(async () => root.unmount());
    node.remove();
  });
});
