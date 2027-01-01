// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  agendaSettings: vi.fn(), agendas: vi.fn(), agenda: vi.fn(), agendaEvents: vi.fn(), agendaLookup: vi.fn(), agendaAction: vi.fn(),
}));
const events = vi.hoisted(() => new Set<(event: unknown) => void>());
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => api }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: (type: string, listener: (event: unknown) => void) => {
  if (type === "hostEvent") events.add(listener);
  return () => events.delete(listener);
} } }));

import { AGENDA_CHANGED_EVENT } from "../src/shared/agendas";
import {
  fileAsk, loadDetail, loadEvents, loadList, refreshProject, resetAgendaStore, RECHECK_MS,
  useAgendaDetail, useAgendaEvents, useAgendaList, useAgendaOn, useFiling,
} from "../src/renderer/src/modules/agenda/store";

const ok = (value: unknown) => ({ ok: true, value });
const list = (projection = "complete") => ok({ projection, items: [], pinned: null, allowedActions: [], orderRevision: 1 });
type Ref = { hostId: string; askId: string };
const bindings = (refs: Ref[], project: string, bindingRevision: number) => ok(refs.map(ref => ({
  ...ref, agenda: { agendaId: project }, bindingRevision, source: "explicit",
})));
const ids = (p: string) => Array.from({ length: 120 }, (_, i) => p + i);
const host = "eva";
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>(done => { resolve = done; });
  return { promise, resolve };
}

function Filing({ project, id }: { project: string; id: string }) {
  const on = useAgendaOn(host, project);
  const read = useFiling(host, project, id, on);
  return <span data-project={project}>{read?.value?.agenda?.agendaId}/{read?.value?.bindingRevision}</span>;
}
function Page({ id }: { id: string }) {
  useAgendaList(host, "A", "open");
  useAgendaDetail(host, "A", id);
  useAgendaEvents(host, "A", id);
  return null;
}

let el: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  el = document.createElement("div");
  root = createRoot(el);
  api.agendaSettings.mockResolvedValue(ok({ effectiveEnabled: true, hostName: "eva-host" }));
  api.agendas.mockResolvedValue(list());
  api.agenda.mockResolvedValue(ok({ projection: "complete" }));
  api.agendaEvents.mockResolvedValue(ok({ events: [] }));
  api.agendaAction.mockResolvedValue(ok({}));
  api.agendaLookup.mockImplementation(async (p: string, refs: Ref[]) => bindings(refs.filter(r => r.askId.startsWith(p)), p, 5));
});
afterEach(() => {
  act(() => root.unmount());
  resetAgendaStore();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("refreshes only A's mounted views and bindings, leaving all 120 of B's bindings intact", async () => {
  for (const filter of ["open", "paused", "closed", "all"] as const) await loadList(host, "A", filter);
  for (const id of ids("A").slice(0, 25)) await Promise.all([loadDetail(host, "A", id), loadEvents(host, "A", id)]);
  const rows = ["A", "B"].flatMap(p => ids(p).map(id => <Filing key={id} project={p} id={id} />));
  await act(async () => root.render(<><Page id="A0" />{rows}</>));
  const count = (project: string) => [...el.querySelectorAll(`[data-project="${project}"]`)].filter(e => e.textContent === project + "/5").length;
  expect(count("A")).toBe(120);
  expect(count("B")).toBe(120);
  const settingsReads = api.agendaSettings.mock.calls.length;
  vi.clearAllMocks();
  await act(async () => refreshProject(host, "A"));
  expect(count("B")).toBe(120);
  expect(settingsReads).toBe(2);
  expect(api.agendas).toHaveBeenCalledTimes(1);
  expect(api.agenda.mock.calls).toEqual([["A", "A0"]]);
  expect(api.agendaEvents.mock.calls).toEqual([["A", "A0"]]);
  expect(api.agendaLookup.mock.calls.map(([p, refs]) => [p, refs.length])).toEqual([["A", 100], ["A", 20]]);
  expect(api.agendaLookup.mock.calls.flatMap(([, refs]) => refs.map((ref: Ref) => ref.askId))).toEqual(ids("A"));
  await act(async () => root.render(null));
  vi.clearAllMocks();
  await act(async () => refreshProject(host, "A"));
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it("keeps distinct bindings and expected revisions when two projects have the same ask ID", async () => {
  api.agendaLookup.mockImplementation(async (p: string, refs: Ref[]) => bindings(refs, p, p === "A" ? 8 : 3));
  await act(async () => root.render(<><Filing project="A" id="same" /><Filing project="B" id="same" /></>));
  expect(el.textContent).toBe("A/8B/3");
  await act(async () => { await fileAsk(host, "A", "same", null); });
  expect(api.agendaAction).toHaveBeenCalledWith("A", expect.objectContaining({ agendaId: "A", expectedBindingRevision: 8 }));
});

it("routes host events to the matching project and detail, retaining shared subscriptions until the last unmount", async () => {
  const emit = (hostId: string, projectId: string, agendaId?: string) => {
    for (const cb of events) cb({ hostId, envelope: { cutex: { method: AGENDA_CHANGED_EVENT, params: { projectId, agendaId } } } });
  };
  await act(async () => root.render(<><Page id="a" /><Page id="b" /><Page id="a" /><Filing project="A" id="A0" /></>));
  await act(async () => root.render(<><Page id="a" /><Page id="b" /><Filing project="A" id="A0" /></>));
  vi.clearAllMocks();
  await act(async () => { emit("other", "A", "a"); emit(host, "B"); emit(host, "A", "a"); });
  expect(api.agendaSettings).not.toHaveBeenCalled();
  expect(api.agenda.mock.calls).toEqual([["A", "a"]]);
  expect(api.agendaEvents.mock.calls).toEqual([["A", "a"]]);
  expect(api.agendas).toHaveBeenCalledTimes(1);
  expect(api.agendaLookup).toHaveBeenCalledTimes(1);
  vi.clearAllMocks();
  await act(async () => { emit(host, "A"); });
  expect(api.agendaSettings.mock.calls).toEqual([["A"]]);
  expect(api.agenda.mock.calls).toEqual([["A", "a"], ["A", "b"]]);
});

it("coalesces a burst during a read and ignores the superseded lookup even when the trailing read fails", async () => {
  const delayed = deferred();
  const detail = deferred();
  await act(async () => root.render(<><Page id="a" /><Page id="a" /><Filing project="A" id="A0" /></>));
  vi.clearAllMocks();
  api.agendaLookup.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce({ ok: false, code: "busy", message: "busy" });
  api.agenda.mockReturnValueOnce(detail.promise);
  await act(async () => refreshProject(host, "A"));
  await act(async () => { for (let i = 0; i < 10; i++) refreshProject(host, "A"); });
  expect(api.agendaLookup).toHaveBeenCalledTimes(1);
  expect(api.agenda).toHaveBeenCalledTimes(1);
  await act(async () => { delayed.resolve(ok([])); detail.resolve(ok({})); });
  expect(api.agendaLookup).toHaveBeenCalledTimes(2);
  expect(api.agenda).toHaveBeenCalledTimes(2);
  expect(el.textContent).toBe("A/5");
  await act(async () => refreshProject(host, "A"));
  expect(api.agendaLookup).toHaveBeenCalledTimes(3);
});

it("stops polling partial projections on unmount and reads fresh data on return", async () => {
  vi.useFakeTimers();
  api.agendas.mockResolvedValue(list("partial"));
  api.agenda.mockResolvedValueOnce(ok({ projection: "catchingUp" }));
  await act(async () => root.render(<><Page id="a" /><Filing project="A" id="A0" /></>));
  await act(async () => { await vi.advanceTimersByTimeAsync(RECHECK_MS); });
  expect(api.agendas).toHaveBeenCalledTimes(2);
  expect(api.agenda).toHaveBeenCalledTimes(2);
  expect(api.agendaEvents).toHaveBeenCalledTimes(1);
  expect(api.agendaLookup).toHaveBeenCalledTimes(1);
  await act(async () => root.render(null));
  await act(async () => { await vi.advanceTimersByTimeAsync(RECHECK_MS); });
  expect(api.agendas).toHaveBeenCalledTimes(2);
  api.agendaLookup.mockResolvedValue(ok([]));
  await act(async () => root.render(<Filing project="A" id="A0" />));
  expect(el.textContent).toBe("/0");
});
