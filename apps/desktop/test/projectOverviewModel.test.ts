// 项目 › 概览 v2 (owner 2026-11-26): what each block shows (modules/projects/overviewModel.ts).
import { describe, expect, it } from "vitest";
import type { AskSummary, ProjectMemoryView, ServiceView } from "../src/shared/ipc";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
import { busyMembers, closedKind, overviewServiceRows, recentClosed, recentMemory, serviceProblems, serviceRowState, SERVICE_ROWS_MAX } from "../src/renderer/src/modules/projects/overviewModel";

const row = (id: string, status: AgentRow["status"]) => ({ id, status }) as AgentRow;
const ask = (askId: string, o: Partial<AskSummary>) => ({ askId, title: askId, projectId: "p", updatedAt: "2026-11-26T00:00:00Z", ...o }) as AskSummary;

describe("project overview model", () => {
  it("成员: working members (running / waiting) other than the Director, at most 4 (v2, owner 2026-12-03), then how many more", () => {
    const online = [row("dir", "running"), ...Array.from({ length: 7 }, (_, i) => row(`b${i}`, i % 2 ? "running" : "needsInput")), row("idle", "idle")];
    const busy = busyMembers(online, "dir");
    expect(busy.shown.map((r) => r.id)).toEqual(["b0", "b1", "b2", "b3"]);
    expect(busy).toMatchObject({ more: 3, total: 7 });
    expect(busyMembers([row("a", "idle")], null)).toEqual({ shown: [], more: 0, total: 0 });
  });

  it("最近完成: this project's closed delegations, newest first; today's count with the failed ones", () => {
    const now = new Date(2026, 10, 26, 15, 0).getTime();
    const at = (h: number, day = 26) => new Date(2026, 10, day, h).toISOString();
    const rows = [
      ask("old", { closed: "completed", execution: "answered", closedAt: at(10, 25) }),
      ask("a", { closed: "completed", execution: "answered", closedAt: at(9) }),
      ask("b", { closed: "abandoned", execution: "failed", closedAt: at(12) }),
      ask("c", { closed: "stopped", execution: "interrupted", closedAt: at(14) }),
      ask("other", { closed: "completed", execution: "answered", closedAt: at(13), projectId: "q" }),
      ask("open", { execution: "running" }),
    ];
    const r = recentClosed(rows, "p", now, 3);
    expect(r.rows.map((d) => d.askId)).toEqual(["c", "b", "a"]);
    expect(r.today).toEqual({ done: 3, failed: 1 });
    expect(r.rows.map(closedKind)).toEqual(["stopped", "failed", "done"]);
  });

  it("服务 「N 个要看看」: the 服务 page's 失败 rule (Director 2026-12-11) — crash loops first, then unreachable; stopped / sleeping / starting are not problems", () => {
    const s = (slug: string, health: ServiceView["health"], o: Partial<ServiceView> = {}) => ({ slug, health, runtime: "managed", ...o }) as ServiceView;
    const r = serviceProblems([s("ok", "reachable"), s("start", "starting"), s("idle", "stoppedIdle"), s("off", "stopped"), s("down", "unreachable"), s("loop", "crashLooped"), s("woke", "stoppedIdle", { idleWakeFailedAt: "2026-12-11T00:00:00Z" }), s("odd", "paused" as ServiceView["health"]), s("page", "unreachable", { runtime: "static" }), s("link", "unreachable", { runtime: "external" }), s("worker", "unreachable", { runtime: "worker" }), s("gone", "crashLooped", { archived: true })]);
    expect(r.problems.map((x) => x.slug)).toEqual(["loop", "down", "page", "woke", "odd"]);
    expect(r.rest).toBe(7);
  });

  it("记忆: newest updates first; older hosts without times show none", () => {
    const memory = { dir: "", entries: [
      { file: "a.md", name: "a", updatedAt: "2026-11-20T00:00:00Z" },
      { file: "b.md", name: "b", updatedAt: "2026-11-26T00:00:00Z" },
      { file: "c.md", name: "c" },
      { file: "d.md", name: "d", updatedAt: "2026-11-24T00:00:00Z" },
      { file: "e.md", name: "e", updatedAt: "2026-11-01T00:00:00Z" },
    ] } as ProjectMemoryView;
    expect(recentMemory(memory).map((e) => e.name)).toEqual(["b", "d", "a"]);
    expect(recentMemory({ dir: "", entries: [{ file: "x", name: "x" }] } as ProjectMemoryView)).toEqual([]);
    expect(recentMemory(null)).toEqual([]);
  });

  // 记忆 · 服务 (owner 2026-12-11, 「pin 展示几个并且 pin 几个」).
  describe("服务 rows of the 记忆 · 服务 card", () => {
    const key = (slug: string) => JSON.stringify(["local", slug]);
    const s = (slug: string, o: Partial<ServiceView> = {}) => ({ slug, health: "reachable", runtime: "managed", hidden: false, archived: false, lastTrafficAt: null, ...o }) as ServiceView;
    const services = [s("a", { lastTrafficAt: "2026-12-10T01:00:00Z" }), s("b", { lastTrafficAt: "2026-12-11T01:00:00Z" }), s("c"), s("d", { lastTrafficAt: "2026-12-09T01:00:00Z", hidden: true }), s("e", { archived: true, lastTrafficAt: "2026-12-11T05:00:00Z" }), s("f", { lastTrafficAt: "2026-12-08T00:00:00Z" }), s("g", { lastTrafficAt: "2026-12-07T00:00:00Z" }), s("h", { lastTrafficAt: "2026-12-06T00:00:00Z" })];

    const slugs = (rows: { s: ServiceView; pinned: boolean }[]) => rows.map((r) => `${r.pinned ? "📌" : ""}${r.s.slug}`);

    it("pinned ones first in the 服务 page's pin order (other projects' and archived pins left out), then the most recently used that are not pinned, SERVICE_ROWS_MAX in all", () => {
      expect(SERVICE_ROWS_MAX).toBe(4);
      expect(slugs(overviewServiceRows(services, [key("c"), key("elsewhere"), key("e"), key("a")], key))).toEqual(["📌c", "📌a", "b", "f"]);
      expect(slugs(overviewServiceRows(services, ["c", "a", "b", "f", "g", "h"].map(key), key))).toEqual(["📌c", "📌a", "📌b", "📌f"]);
      // A hidden pinned service: the owner pinned it, so it shows (an unpinned hidden one is not recent).
      expect(slugs(overviewServiceRows(services, [key("d")], key))).toEqual(["📌d", "b", "a", "f"]);
      // Another host's pin of the same slug is not this one.
      expect(slugs(overviewServiceRows(services, [JSON.stringify(["remote", "a"])], key))).toEqual(["b", "a", "f", "g"]);
    });

    it("without pins: the most recently used (the 服务 page's 最近用过 — active, used through cutex, newest first)", () => {
      expect(slugs(overviewServiceRows(services, [], key))).toEqual(["b", "a", "f", "g"]);
      expect(overviewServiceRows([s("x")], [], key)).toEqual([]);
    });

    it("pinning a recent row moves it up into the pinned group and the count stays (no jump); unpinning puts it back among the recent", () => {
      const before = overviewServiceRows(services, [], key);
      const pinned = overviewServiceRows(services, [key("f")], key);
      expect(slugs(pinned)).toEqual(["📌f", "b", "a", "g"]);
      expect(pinned).toHaveLength(before.length);
      expect(slugs(overviewServiceRows(services, [key("f"), key("a")], key))).toEqual(["📌f", "📌a", "b", "g"]);
      expect(overviewServiceRows(services, [], key)).toEqual(before);
    });

    it("a row's state: a dot tone and the state; an unknown health is `other` (the row shows its raw code)", () => {
      expect(serviceRowState(s("x"))).toEqual({ state: "running", tone: "ok" });
      expect(serviceRowState(s("x", { runtime: "static" }))).toEqual({ state: "available", tone: "ok" });
      expect(serviceRowState(s("x", { health: "starting" }))).toEqual({ state: "starting", tone: "warn" });
      expect(serviceRowState(s("x", { health: "stoppedIdle" }))).toEqual({ state: "sleeping", tone: "idle" });
      expect(serviceRowState(s("x", { health: "stoppedIdle", idleWakeFailedAt: "2026-12-11T00:00:00Z" }))).toEqual({ state: "wakeFailed", tone: "danger" });
      expect(serviceRowState(s("x", { health: "stopped" }))).toEqual({ state: "stopped", tone: "idle" });
      expect(serviceRowState(s("x", { health: "crashLooped" }))).toEqual({ state: "crashLooped", tone: "danger" });
      expect(serviceRowState(s("x", { health: "unreachable" }))).toEqual({ state: "unreachable", tone: "danger" });
      expect(serviceRowState(s("x", { health: "unreachable", runtime: "worker" }))).toEqual({ state: "restarting", tone: "warn" });
      expect(serviceRowState(s("x", { health: "paused" as ServiceView["health"] }))).toEqual({ state: "other", tone: "warn" });
      // As the 服务 page marks them: an external link amber when it does not answer, a static page red when its files cannot be served.
      expect(serviceRowState(s("x", { health: "unreachable", runtime: "external" }))).toEqual({ state: "unreachable", tone: "warn" });
      expect(serviceRowState(s("x", { health: "starting", runtime: "external" }))).toEqual({ state: "starting", tone: "ok" });
      expect(serviceRowState(s("x", { health: "unreachable", runtime: "static" }))).toEqual({ state: "unreachable", tone: "danger" });
    });
  });
});
