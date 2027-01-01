// 构筑's preview mock (modules/work-modes/mock.ts) answers in the contract's shapes: every reply passes main's readers,
// writes are fenced and replayable, and the G §5 scenarios show what they name.
import { afterEach, expect, it, vi } from "vitest";
import * as R from "../src/shared/workModes";
import type { DesktopApi } from "../src/shared/ipc";

async function host(wm?: string) {
  vi.resetModules();
  vi.stubGlobal("location", { search: wm ? `?wm=${wm}` : "" });
  const { mock } = await import("../src/renderer/src/modules/work-modes/mock");
  const emitted: unknown[] = [];
  const core = {
    projectRecords: () => ({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva" }, { project_id: "waveline", director_cutex_session_id: "wave" }] } }),
    emitHost: (method: string, params: unknown) => emitted.push({ method, params }),
  };
  return { api: mock.api!(core as never) as Required<Pick<DesktopApi, "workModesList" | "workModesHistory" | "workModesDetail" | "workModesChange" | "workModesPreview" | "workModesIsolation" | "workModesResolve" | "workModesTraffic" | "workModesReason" | "workModesCards" | "workModesAct">>, emitted };
}
const value = <T,>(r: { ok: boolean; value?: T }): T => { expect(r.ok).toBe(true); return r.value!; };
afterEach(() => vi.unstubAllGlobals());

it("default (drafts): replies read through main's readers; a newer host's version is marked unread", async () => {
  const { api } = await host();
  const list = value(await api.workModesList("desktop"));
  expect(R.readList(list)).not.toBeNull();
  expect(list.head).toMatchObject({ phase: "active", active: 2, activeName: "发版", pending: null });
  expect(list.modes.items.map((m) => [m.id, m.active])).toEqual([["night", false], ["release", true], ["focus-ui", false]]);
  const history = value(await api.workModesHistory("desktop"));
  expect(R.readHistory(history)?.items.map((i) => i.revision)).toEqual([6, 5, 4, 3, 2, 1]);
  expect(value(await api.workModesDetail("desktop", 6)).unread).toEqual(["policy.quietHours"]);
  expect(value(await api.workModesDetail("desktop", 5)).unread).toEqual([]);
  expect(R.readTraffic(value(await api.workModesTraffic("desktop")))?.items.length).toBeGreaterThan(0);
  expect(R.readCards(value(await api.workModesCards("desktop")))?.items[0]?.audience).toBe("owner");
  expect(value(await api.workModesList("waveline")).head).toMatchObject({ revision: 0, active: null, phase: "disabled" });
});

it("writes are fenced; the same action id and body replays the first receipt", async () => {
  const { api, emitted } = await host();
  const h = value(await api.workModesList("desktop")).head;
  const command: R.Command = { expectedRevision: h.revision, expectedRoster: h.roster, expectedDirectorEpoch: h.directorEpoch, actionId: "a1", change: { activate: { version: 4 } } };
  const first = value(await api.workModesChange("desktop", command));
  expect(R.readChangeResult(first)).toMatchObject({ replayed: false, head: { active: 4 } });
  expect(value(await api.workModesChange("desktop", command))).toMatchObject({ replayed: true });
  expect(await api.workModesChange("desktop", { ...command, change: "disable" })).toMatchObject({ ok: false, code: "action_conflict" });
  expect(await api.workModesChange("desktop", { ...command, actionId: "a2" })).toMatchObject({ ok: false, code: "revision_conflict" });
  expect(emitted).toHaveLength(1);
});

it("preview keeps the original refusal, holds for focus and asks to recheck a missing category", async () => {
  const { api } = await host();
  const h = value(await api.workModesList("desktop")).head;
  const s = (key: string, from: string, to: string, channel: R.KnownChannel, host = "mock"): R.Sample => ({ key, source: { host: "mock", session: from }, target: { host, session: to }, channel, address: "explicit" });
  const draft = value(await api.workModesDetail("desktop", 5)).command!.change as { save: R.Policy };
  const r = R.readPreviewResult(value(await api.workModesPreview("desktop", { expectedRevision: h.revision, expectedRoster: h.roster, expectedDirectorEpoch: h.directorEpoch, candidate: { draft: draft.save }, samples: [s("a", "alden", "eva", "delegate"), s("b", "alden", "mika", "delegate"), s("c", "alden", "x", "delegate", "remote")] })))!;
  expect(r.impact.alarms).toBeNull();
  expect(r.results[0]!.candidate?.original).toMatchObject({ gate: "denied", code: "director_request_required" });
  expect(r.results[1]!.candidate?.effect).toBe("hold");
  expect(r.results[2]!.uncertain).toContain("remote_proof_missing");
});

it("scenarios: empty, foreign (read-only), blocked, partial resolve, gap with missing facts, expired card", async () => {
  expect(value(await (await host("empty")).api.workModesList("desktop"))).toMatchObject({ head: { revision: 0, active: null }, modes: { items: [] } });
  const foreign = (await host("foreign")).api;
  expect(value(await foreign.workModesList("desktop")).head).toMatchObject({ binding: "foreignDisabled", phase: "disabled" });
  expect(await foreign.workModesHistory("desktop")).toMatchObject({ ok: false, code: "work_mode_unavailable" });
  expect(value(await (await host("blocked")).api.workModesList("desktop")).head).toMatchObject({ phase: "blocked", reason: "policy_store_unreadable", sealed: null });
  const partial = (await host("partial")).api;
  const iso = value(await partial.workModesIsolation("desktop"));
  expect(iso.head.phase).toBe("isolating");
  const items = iso.rows.items.filter((r) => r.actions.includes("restore")).map((r) => ({ id: r.id, expectedItemRevision: r.revision, action: "restore" as const }));
  const res = value(await partial.workModesResolve("desktop", { expectedRevision: iso.head.revision, expectedRoster: iso.head.roster, expectedDirectorEpoch: iso.head.directorEpoch, actionId: "r", items }));
  expect(res.items.map((i) => i.outcome)).toEqual(["queued", "blocked", "queued"]);
  const gap = (await host("gap")).api;
  expect(value(await gap.workModesTraffic("desktop"))).toMatchObject({ gap: true, counts: null });
  expect(value(await gap.workModesReason("desktop", "ev-7"))).toMatchObject({ then: null, factsChanged: null });
  const cards = (await host("cards")).api;
  expect(await cards.workModesAct("desktop", "card-2", { expectedRevision: 0, expectedRoster: 0, expectedDirectorEpoch: null, actionId: "c", expectedCardRevision: 1, expectedGeneration: 2, action: "wait", until: "2026-12-19T00:00:00Z" })).toMatchObject({ ok: false, code: "card_changed" });
});

it("a recent event previews as it happened; an unknown one stays uncertain", async () => {
  const { api } = await host();
  const h = value(await api.workModesList("desktop")).head;
  const fence = { expectedRevision: h.revision, expectedRoster: h.roster, expectedDirectorEpoch: h.directorEpoch };
  const r = value(await api.workModesPreview("desktop", { ...fence, candidate: "disable", samples: [{ key: "a", eventId: "ev-9" }, { key: "b", eventId: "ev-404" }] }));
  expect(R.readPreviewResult(r)).not.toBeNull();
  expect(r.results.map((i) => [i.key, i.current?.effect, i.candidate?.effect, i.uncertain])).toEqual([["a", "hold", "unchanged", []], ["b", "unchanged", "unchanged", ["event_not_found"]]]);
});

// Review 2026-12-19 (G0 P2): a replay returns the first receipt with the head as it is now.
it("a replay after a later command keeps its receipt and returns the current head", async () => {
  const { api } = await host();
  const get = async () => value(await api.workModesList("desktop")).head;
  const command = async (actionId: string, change: R.Command["change"]): Promise<R.Command> => {
    const h = await get();
    return { actionId, expectedRevision: h.revision, expectedRoster: h.roster, expectedDirectorEpoch: h.directorEpoch, change };
  };
  const original = await command("first", "disable");
  const receipt = value(await api.workModesChange("desktop", original)).receipt;
  value(await api.workModesChange("desktop", await command("next", { activate: { version: 2 } })));
  const fresh = await get();
  const replayed = value(await api.workModesChange("desktop", original));
  expect(replayed.receipt).toEqual(receipt);
  expect(replayed.head).toMatchObject({ revision: fresh.revision, active: 2 });
});
