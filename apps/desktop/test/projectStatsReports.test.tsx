// @vitest-environment jsdom
// 统计 reads (owner 2026-12-14, lib/spend useProjectStats): the recent report is cutex's default range (the 7 days
// ending the host's own today, which its `to` names); 30 天 / 全部 read the settled past before it once, from the
// host's first recorded day, kept per host and grouping; new usage reads only the recent report again; two hosts never
// share a report.
import { createElement as h } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectStats } from "../src/renderer/src/lib/projectStats";

type Query = { from?: string; to?: string; groupBy: string[] };
const fx = vi.hoisted(() => ({
  calls: [] as { host: string; q: Query }[],
  state: { hosts: { active: "local" } } as Record<string, unknown>,
  seen: null as ProjectStats | null | undefined,
}));

const HOST_TODAY = "2026-12-14";
const rowsOf = (host: string, q: Query) => {
  const r = (day: string, agent: string, total: number) => ({ key: { project: "p1", agent, day }, total, turns: 1, estimatedCost: total / 1000 });
  if (q.from === undefined) return host === "local" ? [r(HOST_TODAY, "eva", 100), r("2026-12-10", "alden", 50)] : [r(HOST_TODAY, "bob", 7)];
  return host === "local" ? [r("2026-12-01", "mika", 1000), r("2026-09-20", "kai", 9000)] : [r("2026-11-01", "bob", 3)];
};
vi.mock("../src/renderer/src/bridge", () => {
  const usageOf = (host: string) => (q: Query) => {
    fx.calls.push({ host, q });
    return Promise.resolve({ currency: "USD", from: q.from ?? "2026-12-08", to: q.to ?? HOST_TODAY, rows: rowsOf(host, q), recordingSince: "2026-09-02T02:00:00Z" });
  };
  return { api: { usage: usageOf("local") }, apiFor: (id: string) => ({ usage: usageOf(id) }), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
  featuresOf: () => new Set(["usage-ledger"]),
}));

const { useProjectStats, resetSpendForTests, REFRESH_DELAY_MS } = await import("../src/renderer/src/lib/spend");
const { agentUsageChanged } = await import("../src/renderer/src/lib/usageSignal");

function Probe({ hostId, past }: { hostId: string; past: boolean }) {
  fx.seen = useProjectStats(hostId, "p1", "Project", past);
  return null;
}

let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const show = async (hostId: string, past: boolean) => {
  await act(async () => root.render(h(Probe, { hostId, past })));
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  resetSpendForTests();
  fx.calls = [];
  fx.seen = undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetSpendForTests();
  vi.useRealTimers();
});

describe("统计 reports", () => {
  it("今天 / 7 天: one read of the host's own 7 days; its `to` is today", async () => {
    await show("local", false);
    expect(fx.calls).toEqual([{ host: "local", q: { groupBy: ["project", "agent", "day"] } }]);
    expect(fx.seen!.day).toBe(HOST_TODAY);
    expect(fx.seen!.lines.today.tokens).toBe(100);
    expect(fx.seen!.lines.week.tokens).toBe(150);
    expect(fx.seen!.lines.all).toBeUndefined();
  });

  it("30 天 / 全部: the past from the first recorded day, read once and kept; new usage reads only the recent days", async () => {
    await show("local", true);
    expect(fx.calls.map((c) => c.q.from ?? "host")).toEqual(["host", "2026-09-02"]);
    expect(fx.calls[1]!.q.to).toBe("2026-12-07");
    expect(fx.seen!.lines.month!.tokens).toBe(1150);
    expect(fx.seen!.lines.all!.tokens).toBe(10_150);
    expect(fx.seen!.since).toBe("2026-09-02");
    // Back to 7 天 and to 全部 again: no new read.
    await show("local", false);
    await show("local", true);
    expect(fx.calls).toHaveLength(2);
    agentUsageChanged("local");
    await act(async () => { vi.advanceTimersByTime(REFRESH_DELAY_MS); });
    await flush();
    expect(fx.calls.map((c) => c.q.from ?? "host")).toEqual(["host", "2026-09-02", "host"]);
  });

  it("another host has its own reports", async () => {
    await show("local", true);
    await show("remote", true);
    expect(fx.calls.filter((c) => c.host === "remote").map((c) => c.q.from ?? "host")).toEqual(["host", "2026-09-02"]);
    expect(fx.seen!.lines.week.tokens).toBe(7);
    expect(fx.seen!.lines.all!.tokens).toBe(10);
    expect(fx.seen!.members.all!.map((m) => m.key)).toEqual(["bob"]);
  });
});
