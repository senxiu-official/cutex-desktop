// Owner pause of delegations (cutex asks-pause-v2): store actions, the agent menu item, and the
// queue tray's 插话 guard during a delegation turn.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queueSendNowMode } from "../src/renderer/src/lib/delegationTurn";
import { normalizeEntries, type MenuAction } from "../src/renderer/src/lib/contextMenu";
import { viewKey } from "../src/renderer/src/lib/viewKey";
// The store and the menus at the top (bridge mocked — vi.mock is hoisted): loaded inside the first test they cost
// it up to 3 s alone and timed it out (5 s) under the full suite's load. Same single instances as before.
import { useApp } from "../src/renderer/src/store";
import { agentMenu } from "../src/renderer/src/lib/menus";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const PAUSE = { since: "2026-10-08T12:00:00Z", by: "owner", origin: "ownerPause" as const };
const api = vi.hoisted(() => ({
  asksPause: vi.fn(async () => ({ asksPaused: { since: "2026-10-08T12:00:00Z", by: "owner", origin: "ownerPause" }, changed: true })),
  asksResume: vi.fn(async () => ({ asksPaused: null, changed: true })),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, onEvent: () => () => {} }));

const t = (key: string) => key;

async function seed(features: string[], asksPaused: typeof PAUSE | null = null) {
  useApp.setState({ features: new Set(features), sessions: { [viewKey("local", "a")]: { asksPaused } as never } });
  return useApp;
}

const session = { cutexSessionId: "a", displayName: "A", lifecycle: "active", runtime: { activeTurnId: null } } as never;

describe("asks pause (asks-pause-v2)", () => {
  beforeEach(() => {
    api.asksPause.mockClear();
    api.asksResume.mockClear();
  });

  it("pause / resume call cutex and keep the returned state", async () => {
    const useApp = await seed(["asks-pause-v2"]);
    await useApp.getState().pauseAsks("a");
    expect(api.asksPause).toHaveBeenCalledWith("a");
    expect(useApp.getState().sessions[viewKey("local", "a")]?.asksPaused).toEqual(PAUSE);
    await useApp.getState().resumeAsks("a");
    expect(api.asksResume).toHaveBeenCalledWith("a");
    expect(useApp.getState().sessions[viewKey("local", "a")]?.asksPaused).toBeNull();
  });

  it("older daemons: no calls", async () => {
    const useApp = await seed(["queue-pause"]);
    await useApp.getState().pauseAsks("a");
    await useApp.getState().resumeAsks("a");
    expect(api.asksPause).not.toHaveBeenCalled();
    expect(api.asksResume).not.toHaveBeenCalled();
  });

  it("explains held results and questions before pausing, then explains release", async () => {
    for (const key of ["menu.asksPauseHint", "asksPause.pauseHint", "asksPause.pauseHintStop", "asksPause.titleHint", "asksPause.resumeHint"] as const) {
      expect(zhCN[key]).toMatch(/结果.*提问/);
      expect(en[key]).toMatch(/results.*questions/i);
    }
    await seed(["asks-pause-v2"], PAUSE);
    const rows = normalizeEntries(agentMenu(session, t as never));
    expect(rows).toContainEqual(expect.objectContaining({ label: "menu.asksResume", info: "asksPause.resumeHint" }));
  });

  it("agent menu offers 暂停委托 / 继续委托 only with the capability", async () => {
    const labels = () => normalizeEntries(agentMenu(session, t as never)).map((e) => (e === "separator" ? "|" : (e as MenuAction).label));
    await seed(["asks-pause-v2"]);
    expect(labels()).toContain("menu.asksPause");
    await seed(["asks-pause-v2"], PAUSE);
    expect(labels()).toContain("menu.asksResume");
    expect(labels()).not.toContain("menu.asksPause");
    await seed([]);
    expect(labels().some((l) => l.startsWith("menu.asks"))).toBe(false);
  });
});

describe("queue tray 插话 during a delegation turn", () => {
  it("asks first only in a delegation turn with the steer-keys setting off", () => {
    expect(queueSendNowMode({ delegation: true, allowSteerKeys: false })).toBe("confirm");
    expect(queueSendNowMode({ delegation: true, allowSteerKeys: true })).toBe("steer");
    expect(queueSendNowMode({ delegation: false, allowSteerKeys: false })).toBe("steer");
  });
});
