// @vitest-environment jsdom
// 项目 › 构筑 › 图 (G3; design §3.1, owner 2026-12-14 / 12-18):
// - the members sit round the Director; dragged spots are kept on this device only (nothing is sent), 整理位置 puts the
//   automatic layout back with 撤销, the arrow keys move a focused member;
// - selecting a member asks the host once for its lines (one sample per other member, one channel; 去向 / 来源) and
//   draws each answer as the host gives it: refused lines dotted red, 待确认 never drawn as 照常;
// - the status symbols: the loadout's state, 已暂停, 有待处置 (the isolation list), 被构筑拒绝 (a refused line, never over the
//   member's own isolation); a missing answer for a draft or another version is 待确认, never the version in use's;
// - the inspector edits the draft (state, 收到时默认), lists the rules naming the member and starts 预演 with it;
// - 列表 shows the same in rows; a version this desktop cannot read whole is read-only and says why.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Policy, PreviewItem } from "../src/shared/workModes";

const fx = vi.hoisted(() => ({
  api: null as unknown,
  calls: [] as { name: string; args: unknown[] }[],
  undo: [] as { text: string; undo: () => unknown }[],
  catalog: {} as Record<string, string>,
  paused: new Set<string>(),
}));
const fill = (text: string, vars?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (all, name: string) => (vars && name in vars ? String(vars[name]) : all));

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  bridge: { on: () => () => {} },
}));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) => {
      fx.calls.push({ name, args });
      return (fx.api as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
    },
  }),
}));
vi.mock("../src/renderer/src/store", async (original) => ({ ...(await original<object>()), featuresOf: () => new Set(["work-modes-v1"]) }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars), locale: "zh-CN" }),
  translate: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars),
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: (text: string, undo: () => unknown) => fx.undo.push({ text, undo }), deferWithUndo: () => {} }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: () => {} }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => true, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {}, openPage: () => {} } } }));
// The members' looks come from the sidebar's attention sources (covered there): here eva holds the Director seat and
// `fx.paused` are paused.
vi.mock("../src/renderer/src/modules/work-modes/graphLook", () => ({
  useMemberLooks: (_host: string, ids: readonly string[]) => new Map(ids.map((id) => [id, { row: null, signal: "idle", needs: null, paused: fx.paused.has(id), director: id === "eva" }])),
}));

const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { zhCN: moduleZh } = await import("../src/renderer/src/modules/work-modes/i18n");
fx.catalog = { ...zhCN, ...moduleZh } as Record<string, string>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MEMBERS = ["eva", "mika", "alden", "helper", "kai"];

async function open(wm: string, over?: (api: Record<string, unknown>) => void, members: readonly string[] = MEMBERS) {
  vi.resetModules();
  vi.stubGlobal("location", { search: `?wm=${wm}` });
  const { mock } = await import("../src/renderer/src/modules/work-modes/mock");
  const core = { projectRecords: () => ({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva" }] } }), emitHost: () => {} };
  const api = mock.api!(core as never) as Record<string, unknown>;
  over?.(api);
  fx.api = api;
  const { useApp } = await import("../src/renderer/src/store");
  useApp.setState({
    sidebar: {
      active: members.map((id) => ({ cutexSessionId: id, displayName: id[0]!.toUpperCase() + id.slice(1) })),
      retired: [],
      hostRows: Object.fromEntries(members.map((id) => [id, { projectId: "desktop" }])),
    } as never,
  });
  return {
    page: await import("../src/renderer/src/modules/work-modes/Page"),
    drafts: await import("../src/renderer/src/modules/work-modes/drafts"),
    previewing: await import("../src/renderer/src/modules/work-modes/previewing"),
  };
}

describe("构筑 › 图", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.calls = [];
    fx.undo = [];
    fx.paused = new Set(["kai"]);
    localStorage.clear();
    // jsdom lays nothing out: the canvas is 600 × 480.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 600, bottom: 480, width: 600, height: 480, toJSON: () => ({}) } as DOMRect);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0)))); };
  /** Past the lines' settle delay. */
  const settle = async () => { await act(async () => void (await new Promise((r) => setTimeout(r, 260)))); await flush(); };
  const render = async (page: { WorkModesPage: unknown }) => { await act(async () => root.render(h(page.WorkModesPage as never, { hostId: "local", projectId: "desktop" } as never))); await flush(); };
  const q = <E extends HTMLElement = HTMLElement>(sel: string) => node.querySelector<E>(sel);
  const click = async (el: HTMLElement | null) => { await act(async () => { el!.click(); }); await flush(); };
  const nodeOf = (id: string) => q(`[data-work-mode-graph-node='${id}']`)!;
  const radio = (label: string, within: ParentNode = node) => [...within.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === label)!;
  const previews = () => fx.calls.filter((c) => c.name === "workModesPreview").map((c) => c.args[1] as { candidate: unknown; samples: { key: string; source: { session: string }; target: { session: string }; channel: string }[] });

  it("opens on 图: every member round the Director, no line asked before a member is selected", async () => {
    const { page } = await open("graph");
    await render(page);
    expect(q("[data-work-mode-graph]")).not.toBeNull();
    for (const id of MEMBERS) expect(nodeOf(id)).not.toBeNull();
    // The Director in the middle of the 600 × 480 canvas.
    const eva = nodeOf("eva").parentElement!;
    expect([eva.style.left, eva.style.top]).toEqual(["300px", `${240 - 20}px`]);
    expect(previews()).toEqual([]);
    expect(q("[data-work-mode-graph-pick]")).not.toBeNull();
  });

  it("selecting a member asks once for its lines and draws the host's answers; 来源 asks the other way", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    expect(previews()).toHaveLength(1);
    const asked = previews()[0]!;
    expect(asked.candidate).toBe("current");
    // 全部工作类 by default: every other member on each work channel.
    const work = ["delegate", "followUp", "reopen", "retry", "coordinate", "join", "reassign"];
    expect(asked.samples.map((s) => [s.source.session, s.target.session, s.channel])).toEqual(["alden", "eva", "helper", "kai"].flatMap((o) => work.map((c) => ["mika", o, c])));
    // alden is isolated in the loadout in use: the host refuses it — dotted red; alden keeps its own isolation symbol
    // and says 被构筑拒绝 in words.
    expect(q("[data-work-mode-line='alden']")!.dataset.tone).toBe("danger");
    expect(nodeOf("alden").querySelector("[data-work-mode-symbol]")!.getAttribute("data-work-mode-symbol")).toBe("isolation");
    expect(q("[data-work-mode-node-words='alden']")!.textContent).toContain(fx.catalog["work-modes.graph.sym.blocked"]);
    // kai is in no isolation: refused by the loadout is its symbol when nothing weighs more.
    expect(q("[data-work-mode-line='kai']")!.dataset.tone).toBe("ok");
    // eva needs a Director request for a delegation: the original permission is said on the line.
    expect(q("[data-work-mode-line='eva']")!.dataset.tone).toBe("danger");
    // Only a delegation needs it: the weightiest answer and on how many of the seven channels.
    expect(q("[data-work-mode-line-label='eva']")!.textContent).toContain(fx.catalog["work-modes.gate.denied"]);
    expect(q("[data-work-mode-line-label='eva']")!.textContent).toContain("1/7");
    await click(radio(fx.catalog["work-modes.graph.way.in"]!));
    await settle();
    expect(previews()).toHaveLength(2);
    expect(previews()[1]!.samples.every((s) => s.target.session === "mika")).toBe(true);
  });

  it("an answer the host could not settle is 待确认, never drawn as 照常", async () => {
    const { page } = await open("graph", (api) => {
      const real = api.workModesPreview as (...a: unknown[]) => Promise<{ ok: true; value: { results: PreviewItem[] } }>;
      api.workModesPreview = async (...a: unknown[]) => {
        const r = await real(...a);
        if (r.ok) r.value.results = r.value.results.map((x) => (x.key.endsWith(":helper") ? { ...x, uncertain: ["category"] } : x));
        return r;
      };
    });
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    expect(q("[data-work-mode-line='helper']")!.dataset.tone).toBe("muted");
    expect(q("[data-work-mode-line-label='helper']")!.textContent).toContain(fx.catalog["work-modes.graph.uncertain"]);
  });

  it("a refused preview says so with the raw code and draws nothing", async () => {
    const { page } = await open("graph", (api) => { api.workModesPreview = async () => ({ ok: false, code: "preview_wedged_x", message: "x" }); });
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    expect(q("[data-work-mode-lines]")).toBeNull();
    expect(q("[data-work-mode-graph]")!.textContent).toContain("preview_wedged_x");
  });

  it("status symbols: the loadout's state, 已暂停 and 有待处置 from the isolation list", async () => {
    const { page } = await open("graph");
    await render(page);
    expect(fx.calls.filter((c) => c.name === "workModesIsolation")).toHaveLength(1);
    const symbol = (id: string) => nodeOf(id).querySelector("[data-work-mode-symbol]")?.getAttribute("data-work-mode-symbol") ?? null;
    expect(symbol("alden")).toBe("isolation");
    expect(symbol("helper")).toBe("externalIsolation");
    expect(symbol("kai")).toBe("paused");
    expect(symbol("eva")).toBe("pending");
    expect(symbol("mika")).toBe("pending");
    expect(q("[data-work-mode-node-words='mika']")!.textContent).toBe(`${fx.catalog["work-modes.node.focus"]} · ${fill(fx.catalog["work-modes.graph.sym.pendingCount"]!, { count: 1 })}`);
    expect(nodeOf("kai").getAttribute("aria-label")).toContain(fx.catalog["work-modes.graph.sym.paused"]);
  });

  it("the inspector edits the draft: the member's state and its receive default; the lines are then asked of the draft", async () => {
    const { page, drafts } = await open("graph");
    await render(page);
    await click(nodeOf("kai"));
    await settle();
    const inspector = q("[data-work-mode-inspector='kai']")!;
    expect(q("[data-work-mode-lines]")).not.toBeNull();
    await click(radio(fx.catalog["work-modes.node.isolation"]!, inspector));
    // The draft changed: kai's lines stay drawn while the new answer is computed.
    expect(q("[data-work-mode-lines]")).not.toBeNull();
    expect(q("[data-work-mode-graph]")!.textContent).toContain(fx.catalog["work-modes.graph.computing"]);
    let p =drafts.draftOf("local", "desktop", "release")!.policy as Policy;
    expect(p.nodes).toContainEqual({ subject: { session: "kai" }, state: "isolation" });
    expect(q("[data-work-mode-state-hint]")!.textContent).toBe(fx.catalog["work-modes.graph.hint.isolation"]);
    const wake = inspector.querySelector<HTMLSelectElement>("[data-work-mode-node-default='wake']")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(wake, "defer"); wake.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    p = drafts.draftOf("local", "desktop", "release")!.policy as Policy;
    expect(p.rules.find((r) => r.id === "node.kai.receive")).toMatchObject({ direction: "receive", source: "any", target: { session: { host: "mock", id: "kai" } }, when: {}, then: { wake: "defer" } });
    expect(q("[data-work-mode-draft-count]")!.dataset.workModeDraftCount).toBe("2");
    await settle();
    const last = previews().at(-1)!;
    expect(last.candidate).toEqual({ draft: p });
    expect(q("[data-work-mode-graph-against]")!.textContent).toBe(fx.catalog["work-modes.graph.against.draft"]);
    // Another member: kai's lines go at once, never drawn as the other's.
    await click(nodeOf("mika"));
    expect(q("[data-work-mode-lines]")).toBeNull();
    await settle();
    expect(q("[data-work-mode-line='kai']")).not.toBeNull();
  });

  it("the inspector lists the rules naming the member (not its own default) and opens one in 规则; 在预演中试 starts 预演 with it", async () => {
    const { page, previewing } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    const listed = [...node.querySelectorAll<HTMLElement>("[data-work-mode-exception]")].map((b) => b.dataset.workModeException);
    expect(listed).toEqual(["hold-ui"]);
    await click(q("[data-work-mode-exception='hold-ui']"));
    expect(q("[data-work-mode-editor='hold-ui']")).not.toBeNull();
    await click(radio(fx.catalog["work-modes.view.graph"]!));
    await click(nodeOf("mika"));
    await click(q("[data-work-mode-try]"));
    expect(q("[data-work-mode-preview]")).not.toBeNull();
    expect(previewing.usePreviewStore.getState().forms["local\ndesktop"]).toMatchObject({ source: "mika", eventId: null });
  });

  it("dragging keeps the spot on this device only; a drag is not a click; 整理位置 puts the ring back with 撤销", async () => {
    const { page } = await open("graph");
    await render(page);
    const before = fx.calls.length;
    const kai = nodeOf("kai");
    const at = () => [kai.parentElement!.style.left, kai.parentElement!.style.top];
    const start = at();
    const pointer = (type: string, x: number, y: number) => act(async () => { kai.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y })); });
    await pointer("pointerdown", 100, 100);
    await pointer("pointermove", 160, 130);
    await pointer("pointerup", 160, 130);
    await click(kai);
    expect(q("[data-work-mode-inspector]")).toBeNull();
    expect(at()).not.toEqual(start);
    expect(JSON.parse(localStorage.getItem("cutex.workModes.layout.v1:local\ndesktop")!)).toHaveProperty("kai");
    expect(fx.calls.slice(before).filter((c) => c.name !== "workModesIsolation")).toEqual([]);
    // A short move is a click.
    await pointer("pointerdown", 100, 100);
    await pointer("pointerup", 102, 101);
    await click(kai);
    expect(q("[data-work-mode-inspector='kai']")).not.toBeNull();
    const moved = at();
    await click(q("[data-work-mode-graph-arrange]"));
    expect(at()).toEqual(start);
    expect(localStorage.getItem("cutex.workModes.layout.v1:local\ndesktop")).toBeNull();
    await act(async () => { await fx.undo.at(-1)!.undo(); });
    await flush();
    expect(at()).toEqual(moved);
  });

  it("整理位置 says why it does nothing while the ring is automatic; the arrow keys move a member", async () => {
    const { page } = await open("graph");
    await render(page);
    const arrange = q("[data-work-mode-graph-arrange]")!;
    expect(arrange.getAttribute("aria-disabled")).toBe("true");
    expect(arrange.dataset.tip).toBe(fx.catalog["work-modes.graph.arrangeNone"]);
    const mika = nodeOf("mika");
    const left = Number.parseFloat(mika.parentElement!.style.left);
    await act(async () => { mika.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    await flush();
    expect(Number.parseFloat(nodeOf("mika").parentElement!.style.left)).toBeCloseTo(left + 0.02 * 600);
    expect(q("[data-work-mode-graph-arrange]")!.getAttribute("aria-disabled")).toBeNull();
  });

  it("列表 shows every member with its state and line; a row selects it", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(radio(fx.catalog["work-modes.graph.shape.list"]!));
    expect(q("[data-work-mode-canvas]")).toBeNull();
    expect([...node.querySelectorAll<HTMLElement>("[data-work-mode-graph-row]")].map((r) => r.dataset.workModeGraphRow)).toEqual(MEMBERS.slice().sort((a, b) => a.localeCompare(b)));
    await click(q("[data-work-mode-graph-row='mika'] button"));
    await settle();
    expect(q("[data-work-mode-inspector='mika']")).not.toBeNull();
    expect(q("[data-work-mode-graph-row='alden']")!.textContent).toContain(fx.catalog["work-modes.effect.reject"]);
  });

  it("a version this desktop cannot read whole is read-only and says why", async () => {
    const { page } = await open("graph");
    await render(page);
    const pick = node.querySelector<HTMLSelectElement>("[data-work-mode-graph] select")!;
    const night = [...pick.options].find((o) => o.textContent!.startsWith("夜间"))!.value;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(pick, night); pick.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect(q("[data-work-mode-graph]")!.dataset.workModeGraph).toBe("read");
    await click(nodeOf("mika"));
    expect(q("[data-work-mode-inspector-read]")!.textContent).toBe(fx.catalog["work-modes.graph.readOnlyUnread"]);
    expect(radio(fx.catalog["work-modes.node.isolation"]!, q("[data-work-mode-inspector]")!).disabled).toBe(true);
  });

  // ── G3b ──
  const setValue = async (el: HTMLSelectElement | HTMLInputElement, value: string) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
    await act(async () => { setter.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
    await flush();
  };
  const thenDim = (key: string) => q<HTMLSelectElement>(`[data-work-mode-line-inspector] [data-work-mode-then-dim='${fx.catalog[key]}']`)!;

  it("连线: the handle, then a click on another member makes a rule for that pair in the draft (撤销 removes it) and opens its line", async () => {
    const { page, drafts } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    await click(q("[data-work-mode-connect-handle='mika']"));
    expect(q("[data-work-mode-connecting]")!.dataset.workModeConnecting).toBe("mika");
    // The source itself is not a target.
    await click(nodeOf("mika"));
    expect(q("[data-work-mode-connecting]")).not.toBeNull();
    await click(nodeOf("kai"));
    expect(q("[data-work-mode-connecting]")).toBeNull();
    const p = () => drafts.draftOf("local", "desktop", "release")!.policy as Policy;
    const made = p().rules.find((r) => r.name === "Mika → Kai")!;
    expect(made).toMatchObject({ direction: "receive", source: { session: { host: "mock", id: "mika" } }, target: { session: { host: "mock", id: "kai" } }, when: { channels: ["delegate", "followUp", "reopen", "retry", "coordinate", "join", "reassign"] }, then: { wake: "quiet" } });
    expect(fx.undo.at(-1)!.text).toBe(fill(fx.catalog["work-modes.graph.pairCreated"]!, { name: "Mika → Kai" }));
    expect(q("[data-work-mode-line-inspector]")!.dataset.workModeLineInspector).toBe("mika>kai");
    expect(q(`[data-work-mode-pair-rule='${made.id}']`)).not.toBeNull();
    // Its five effects are edited here.
    await setValue(thenDim("work-modes.edit.delivery"), "hold");
    await setValue(thenDim("work-modes.edit.wake"), "");
    expect(p().rules.find((r) => r.id === made.id)!.then).toEqual({ delivery: "hold" });
    await act(async () => { await fx.undo.at(-1)!.undo(); });
    await flush();
    expect(p().rules.some((r) => r.id === made.id)).toBe(false);
  });

  it("连线 from the member panel; Esc leaves it without a rule", async () => {
    const { page, drafts } = await open("graph");
    await render(page);
    await click(nodeOf("kai"));
    await click(q("[data-work-mode-connect]"));
    expect(q("[data-work-mode-connecting]")).not.toBeNull();
    await act(async () => { nodeOf("eva").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await flush();
    expect(q("[data-work-mode-connecting]")).toBeNull();
    expect(drafts.draftOf("local", "desktop", "release")).toBeUndefined();
  });

  it("a selected line shows each channel's answer and the rules it hit; a pair without its own rule offers 新建", async () => {
    const { page, drafts } = await open("graph");
    await render(page);
    await click(nodeOf("alden"));
    await click(radio(fx.catalog["work-modes.graph.way.in"]!));
    await settle();
    // mika → alden: the hold-ui rule is about mika as a target, not this pair.
    await click(q("[data-work-mode-line-label='mika']"));
    const panel = q("[data-work-mode-line-inspector]")!;
    expect(panel.dataset.workModeLineInspector).toBe("mika>alden");
    // alden refuses every channel alike: one row naming all seven.
    const rows = [...panel.querySelectorAll("[data-work-mode-line-channels] span")].map((x) => x.textContent);
    expect(rows).toEqual([`${["delegate", "followUp", "reopen", "retry", "coordinate", "join", "reassign"].map((c) => fx.catalog[`work-modes.channel.${c}`]).join("、")}：${fx.catalog["work-modes.effect.reject"]}`]);
    expect(q("[data-work-mode-pair-create]")).not.toBeNull();
    // No rule decided it: alden's own isolation did (review r49 P3-3), not the original permission.
    expect(q("[data-work-mode-no-hits]")!.textContent).toBe(fill(fx.catalog["work-modes.graph.noHitsState"]!, { name: "Alden", state: fx.catalog["work-modes.node.isolation"] }));
    await click(q("[data-work-mode-pair-create]"));
    const made = (drafts.draftOf("local", "desktop", "release")!.policy as Policy).rules.find((r) => r.name === "Mika → Alden")!;
    expect(made.target).toEqual({ session: { host: "mock", id: "alden" } });
    // The line stays selected and now edits its rule.
    expect(q(`[data-work-mode-pair-rule='${made.id}']`)).not.toBeNull();
    await click(q("[data-work-mode-line-back]"));
    expect(q("[data-work-mode-inspector='alden']")).not.toBeNull();
  });

  it("a hit rule on a line opens in 规则", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("eva"));
    await settle();
    await click(q("[data-work-mode-line-label='mika']"));
    expect(q("[data-work-mode-hit='hold-ui']")).not.toBeNull();
    await click(q("[data-work-mode-hit='hold-ui']"));
    expect(q("[data-work-mode-editor='hold-ui']")).not.toBeNull();
  });

  it("an isolated sender's lines are refused (both ways)", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("alden"));
    await settle();
    for (const id of ["eva", "mika", "helper", "kai"]) expect(q(`[data-work-mode-line='${id}']`)!.dataset.tone).toBe("danger");
    // Alden's own isolation says it; the others do not each repeat 被构筑拒绝 (review g3c).
    expect(nodeOf("alden").querySelector("[data-work-mode-symbol]")!.getAttribute("data-work-mode-symbol")).toBe("isolation");
    for (const id of ["eva", "mika", "helper", "kai"]) {
      expect(nodeOf(id).querySelector("[data-work-mode-symbol='blocked']")).toBeNull();
      expect(q(`[data-work-mode-node-words='${id}']`)!.textContent).not.toContain(fx.catalog["work-modes.graph.sym.blocked"]);
    }
  });

  it("review g3c P3-a: 仅外部孤立 does not decide a line inside the project; the two isolations have their own symbols", async () => {
    const { page } = await open("graph");
    await render(page);
    expect(nodeOf("helper").querySelector("[data-work-mode-symbol]")!.getAttribute("data-work-mode-symbol")).toBe("externalIsolation");
    expect(q("[data-work-mode-legend-symbol='externalIsolation']")).not.toBeNull();
    await click(nodeOf("mika"));
    await settle();
    await click(q("[data-work-mode-line-label='helper']"));
    expect(q("[data-work-mode-no-hits]")!.textContent).toBe(fx.catalog["work-modes.graph.noHits"]);
  });

  it("review P2-1: no answer for the draft is 待确认, not the version in use's 照常", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("kai"));
    await settle();
    await click(radio(fx.catalog["work-modes.node.focus"]!, q("[data-work-mode-inspector='kai']")!));
    const channel = q<HTMLSelectElement>("[data-work-mode-graph-channel]")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(channel, "channel:reassign"); channel.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    await settle();
    expect(previews().at(-1)!.candidate).toMatchObject({ draft: {} });
    // The mock host gives no answer for a draft's reassignment to helper; the version in use's would be 照常.
    expect(q("[data-work-mode-line='helper']")!.dataset.tone).toBe("muted");
    expect(q("[data-work-mode-line-label='helper']")!.textContent).toContain(fx.catalog["work-modes.graph.uncertain"]);
    expect(q("[data-work-mode-line='eva']")!.dataset.tone).not.toBe("muted");
  });

  it("review P2-1: no answer for another saved version is 待确认 too", async () => {
    const { page } = await open("graph");
    await render(page);
    const pick = node.querySelector<HTMLSelectElement>("[data-work-mode-graph] select")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(pick, [...pick.options].find((o) => o.textContent!.startsWith("专注 UI"))!.value); pick.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    const channel = q<HTMLSelectElement>("[data-work-mode-graph-channel]")!;
    await act(async () => { setter.call(channel, "channel:reassign"); channel.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    await click(nodeOf("kai"));
    await settle();
    expect(previews().at(-1)!.candidate).toMatchObject({ version: expect.any(Number) });
    expect(q("[data-work-mode-line='helper']")!.dataset.tone).toBe("muted");
  });

  it("review P3-2: another version clears the lines at once instead of keeping the last version's", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    expect(q("[data-work-mode-lines]")).not.toBeNull();
    const pick = node.querySelector<HTMLSelectElement>("[data-work-mode-graph] select")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(pick, [...pick.options].find((o) => o.textContent!.startsWith("专注 UI"))!.value); pick.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(q("[data-work-mode-lines]")).toBeNull();
    await settle();
    expect(q("[data-work-mode-lines]")).not.toBeNull();
  });

  it("one channel instead of the group; 关闭构筑对照生效中 asks for the loadout off and marks what changes", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await settle();
    await setValue(q<HTMLSelectElement>("[data-work-mode-graph-channel]")!, "channel:tell");
    await settle();
    expect(previews().at(-1)!.samples.map((x) => x.channel)).toEqual(["tell", "tell", "tell", "tell"]);
    await setValue(q<HTMLSelectElement>("[data-work-mode-graph-compare]")!, "off");
    await settle();
    expect(previews().at(-1)!.candidate).toBe("disable");
    expect(q("[data-work-mode-graph-against]")!.textContent).toBe(fx.catalog["work-modes.graph.against.off"]);
    // alden is isolated now; with the loadout off it is not: the line says from what to what.
    const line = q("[data-work-mode-line='alden']")!;
    expect(line.dataset.tone).toBe("ok");
    expect(line.hasAttribute("data-changed")).toBe(true);
    expect(q("[data-work-mode-line-label='alden']")!.textContent).toContain(`${fx.catalog["work-modes.effect.reject"]} → ${fx.catalog["work-modes.effect.unchanged"]}`);
  });

  it("其他项目 / 远端主机: an isolated member's lines to them are refused by its state; otherwise none, and the panel says why", async () => {
    const { page } = await open("graph");
    await render(page);
    expect(q("[data-work-mode-aggregate='otherProject']")).not.toBeNull();
    await click(nodeOf("alden"));
    await settle();
    expect(q("[data-work-mode-line='otherProject']")!.dataset.tone).toBe("danger");
    expect(q("[data-work-mode-line='remote']")).not.toBeNull();
    await click(q("[data-work-mode-aggregate='remote']"));
    expect(q("[data-work-mode-aggregate-inspector='remote']")).not.toBeNull();
    expect(q("[data-work-mode-aggregate-line]")!.textContent).toBe(fill(fx.catalog["work-modes.graph.agg.refused"]!, { name: "Alden" }));
    await click(nodeOf("kai"));
    await settle();
    expect(q("[data-work-mode-line='otherProject']")).toBeNull();
    await click(q("[data-work-mode-aggregate='otherProject']"));
    expect(q("[data-work-mode-aggregate-line]")!.textContent).toBe(fill(fx.catalog["work-modes.graph.agg.open"]!, { name: "Kai" }));
    // Asked of the host: only the members, never the aggregates.
    expect(previews().flatMap((p) => p.samples.map((x) => x.target.session)).every((id) => MEMBERS.includes(id))).toBe(true);
  });

  it("review r49 G3b P2-1: past the host's limit, 其余 N 人 with members not asked is 待确认, never 照常", async () => {
    // 44 others × 7 work channels pass 256 samples: the last 8 members are not asked; all of them fold.
    const many = [...MEMBERS, ...Array.from({ length: 40 }, (_, i) => `x${String(i).padStart(2, "0")}`)];
    const { page } = await open("graph", undefined, many);
    await render(page);
    await click(radio(fx.catalog["work-modes.graph.shape.graph"]!, q("[data-work-mode-graph]")!));
    await click(nodeOf("eva"));
    await settle();
    const asked = new Set(previews().at(-1)!.samples.map((x) => x.target.session));
    expect(many.filter((id) => id !== "eva" && !asked.has(id))).toHaveLength(8);
    const line = q("[data-work-mode-line='folded']")!;
    expect(line.dataset.tone).toBe("muted");
    expect(q("[data-work-mode-line-label='folded']")!.textContent).toBe(`${fx.catalog["work-modes.graph.uncertain"]} 8/${q("[data-work-mode-folded]")!.dataset.workModeFolded}`);
  });

  it("review r49 P3-5: 列表 leaves 连线 (it is made on the canvas)", async () => {
    const { page } = await open("graph");
    await render(page);
    await click(nodeOf("mika"));
    await click(q("[data-work-mode-connect-handle='mika']"));
    expect(q("[data-work-mode-connecting]")).not.toBeNull();
    await click(radio(fx.catalog["work-modes.graph.shape.list"]!, q("[data-work-mode-graph]")!));
    expect(q("[data-work-mode-connecting]")).toBeNull();
  });

  it("review g3c: past 24, the fold does not move as a selection's answers arrive", async () => {
    const many = [...MEMBERS, ...Array.from({ length: 22 }, (_, i) => `x${String(i).padStart(2, "0")}`)];
    const { page } = await open("graph", undefined, many);
    await render(page);
    await click(radio(fx.catalog["work-modes.graph.shape.graph"]!, q("[data-work-mode-graph]")!));
    const drawn = () => [...node.querySelectorAll<HTMLElement>("[data-work-mode-graph-node]")].map((b) => b.dataset.workModeGraphNode).sort();
    const before = drawn();
    // alden is isolated: every line from it is refused — the members folded stay folded.
    await click(nodeOf("alden"));
    await settle();
    expect(q("[data-work-mode-line='folded']")!.dataset.tone).toBe("danger");
    expect(drawn()).toEqual(before);
  });

  it("past 24 members: opens on 列表 with a search; 图 folds the members nothing sets into one node that unfolds", async () => {
    const many = [...MEMBERS, ...Array.from({ length: 22 }, (_, i) => `x${String(i).padStart(2, "0")}`)];
    const { page } = await open("graph", undefined, many);
    await render(page);
    expect(q("[data-work-mode-graph-list]")).not.toBeNull();
    const search = q<HTMLInputElement>("[data-work-mode-graph-search] input")!;
    await setValue(search, "x1");
    expect([...node.querySelectorAll<HTMLElement>("[data-work-mode-graph-row]")].map((r) => r.dataset.workModeGraphRow)).toEqual(many.filter((id) => id.startsWith("x1")).sort());
    await act(async () => { search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await flush();
    expect(q("[data-work-mode-inspector='x10']")).not.toBeNull();
    await setValue(search, "");
    await click(radio(fx.catalog["work-modes.graph.shape.graph"]!, q("[data-work-mode-graph]")!));
    // Shown: the Director, the members the loadout sets or that need attention, and the selected one.
    const drawn = () => [...node.querySelectorAll<HTMLElement>("[data-work-mode-graph-node]")].map((b) => b.dataset.workModeGraphNode).sort();
    expect(drawn()).toEqual(["alden", "eva", "helper", "kai", "mika", "x10"]);
    expect(q("[data-work-mode-folded]")!.dataset.workModeFolded).toBe("21");
    await click(q("[data-work-mode-folded]"));
    expect(drawn()).toHaveLength(many.length);
    await click(q("[data-work-mode-graph-fold]"));
    expect(q("[data-work-mode-folded]")).not.toBeNull();
  });

  it("review P3-3: narrow, the panel under the canvas is brought into view when a member or a line is picked", async () => {
    const seen: Element[] = [];
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: function (this: Element) { seen.push(this); } });
    try {
      const { page } = await open("graph");
      await render(page);
      expect(q("[data-work-mode-graph-split]")!.dataset.workModeGraphSplit).toBe("narrow");
      expect(seen).toHaveLength(0);
      await click(nodeOf("mika"));
      await settle();
      expect(seen.at(-1)!.tagName).toBe("ASIDE");
      const n = seen.length;
      await click(q("[data-work-mode-line-label='eva']"));
      expect(seen.length).toBeGreaterThan(n);
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("a read-only version: 连线 and 新建 for a line say why and do nothing", async () => {
    const { page, drafts } = await open("graph");
    await render(page);
    const pick = node.querySelector<HTMLSelectElement>("[data-work-mode-graph] select")!;
    await setValue(pick, [...pick.options].find((o) => o.textContent!.startsWith("夜间"))!.value);
    await click(nodeOf("mika"));
    await settle();
    expect(q("[data-work-mode-connect-handle]")).toBeNull();
    const connect = q("[data-work-mode-connect]")!;
    expect(connect.getAttribute("aria-disabled")).toBe("true");
    expect(connect.dataset.tip).toBe(fx.catalog["work-modes.graph.readOnlyUnread"]);
    await click(connect);
    expect(q("[data-work-mode-connecting]")).toBeNull();
    await click(q("[data-work-mode-line-label='eva']"));
    const create = q("[data-work-mode-pair-create]")!;
    expect(create.getAttribute("aria-disabled")).toBe("true");
    await click(create);
    expect(drafts.draftOf("local", "desktop", "night")).toBeUndefined();
  });
});

describe("构筑 › 图's pure parts", () => {
  it("the ring: the Director in the middle; more than ten members take an inner ring too; kept spots win, clamped", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const few = g.autoLayout(["a", "d", "b"], "d");
    expect(few.d).toEqual({ x: 0.5, y: 0.5 });
    expect(few.a!.y).toBeLessThan(0.5);
    const many = Array.from({ length: 13 }, (_, i) => `m${i}`);
    const ring = g.autoLayout(many, "m0");
    const r = (s: { x: number; y: number }) => Math.hypot(s.x - 0.5, s.y - 0.5);
    expect(new Set(many.slice(1).map((id) => (r(ring[id]!) > 0.3 ? "outer" : "inner")))).toEqual(new Set(["outer", "inner"]));
    const kept = g.placed(["a", "b", "c"], null, { a: { x: 2, y: -1 } });
    expect(kept.a).toEqual({ x: 0.9, y: 0.1 });
    expect(kept.c).toEqual(g.autoLayout(["a", "b", "c"], null).c);
    expect(g.readLayout('{"a":{"x":0.3,"y":0.4},"b":{"x":"1"},"c":null}')).toEqual({ a: { x: 0.3, y: 0.4 } });
    expect(g.readLayout("[1]")).toBeUndefined();
    expect(g.readLayout("{")).toBeUndefined();
  });

  it("samples: one per other member and channel, explicit; past the host's limit the last members are left out and named", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const others = Array.from({ length: 300 }, (_, i) => `m${i}`);
    const one = g.edgeSamples("m0", others, "in", ["tell"], "h1");
    expect(one.samples).toHaveLength(g.SAMPLE_LIMIT);
    expect(one.samples[0]).toEqual({ key: "n:0:m1", source: { host: "h1", session: "m1" }, target: { host: "h1", session: "m0" }, channel: "tell", address: "explicit" });
    expect(one.left).toEqual(others.slice(257));
    const work = g.channelsOf("family:work");
    expect(work).toHaveLength(7);
    const many = g.edgeSamples("m0", others, "out", work, "h1");
    expect(many.samples.length).toBeLessThanOrEqual(g.SAMPLE_LIMIT);
    expect(many.left).toHaveLength(299 - Math.floor(g.SAMPLE_LIMIT / 7));
    expect(g.keyOf("n:3:cutex.a:b")).toEqual({ channel: 3, other: "cutex.a:b" });
    expect(g.channelsOf("channel:tell")).toEqual(["tell"]);
    expect(g.channelsOf("family:nope")).toEqual([]);
  });

  it("a line's look follows the host's answer; the original permission and uncertainty are never hidden", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const exp = (effect: string, gate = "eligible") => ({ original: { gate, code: null, wake: true, ifBusyFail: false, canQuiet: true }, effect, reasons: [], versions: [], hits: [{ scope: { host: "h", project: "p" }, side: "receive", source: "a", target: "b", rule: "r1", dimensions: [] }], pools: [], join: null, escalation: null });
    const item = (candidate: ReturnType<typeof exp> | null, uncertain: string[] = [], current: ReturnType<typeof exp> | null = null): PreviewItem => ({ key: "n:0:b", current, candidate, uncertain, chosen: null, excluded: [], requiresReview: false });
    const asked = "current" as const;
    const edge = (i: PreviewItem) => g.edgeOf(i, asked);
    expect(g.edgeOf(item(exp("unchanged")), asked, ["tell"])).toMatchObject({ other: "b", channel: "tell", tone: "ok", dash: "solid", rules: ["r1"], before: null });
    expect(edge(item(exp("hold")))).toMatchObject({ tone: "warn", dash: "dashed" });
    expect(edge(item(exp("seal")))).toMatchObject({ tone: "danger", dash: "dotted" });
    expect(edge(item(exp("unchanged", "denied")))).toMatchObject({ tone: "danger" });
    expect(edge(item(exp("unchanged", "pendingReview")))).toMatchObject({ tone: "warn" });
    expect(edge(item(exp("reject"), ["category"]))).toMatchObject({ tone: "muted", uncertain: true });
    expect(edge(item(exp("brand_new_effect")))).toMatchObject({ tone: "muted", effect: "brand_new_effect" });
    // The version in use was asked: its own explanation may stand in.
    expect(edge(item(null, [], exp("quiet")))).toMatchObject({ tone: "warn", effect: "quiet", uncertain: false });
    // A draft or another version was asked: a missing answer is 待确认, never the version in use's 照常 (review P2-1).
    const draft = { draft: { schema: 1 as const, id: "p", name: "p", nodes: [], rules: [] } };
    expect(g.edgeOf(item(null, [], exp("unchanged")), draft)).toMatchObject({ tone: "muted", uncertain: true, before: null });
    expect(g.edgeOf(item(null, [], exp("unchanged")), { version: 3 })).toMatchObject({ tone: "muted", uncertain: true });
    expect(g.edgeOf(item(null, [], exp("unchanged")), "disable")).toMatchObject({ tone: "muted", uncertain: true });
    expect(g.refusedByLoadout(edge(item(exp("reject"))))).toBe(true);
    expect(g.refusedByLoadout(edge(item(exp("unchanged", "denied"))))).toBe(false);
    // 对照: what the version in use says, when it differs.
    expect(edge(item(exp("hold"), [], exp("unchanged"))).before).toMatchObject({ effect: "unchanged", tone: "ok" });
    expect(edge(item(exp("hold"), [], exp("hold"))).before).toBeNull();
  });

  it("review r49: 其余 N 人 counts members without an answer as 待确认; a line's words count by colour and name 待确认 under a heavier answer", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const w = await import("../src/renderer/src/modules/work-modes/graphWords");
    const t = (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars);
    const exp = (effect: string, gate = "eligible") => ({ original: { gate, code: null, wake: true, ifBusyFail: false, canQuiet: true }, effect, reasons: [], versions: [], hits: [], pools: [], join: null, escalation: null });
    const at = (ci: number, other: string, candidate: ReturnType<typeof exp> | null, uncertain: string[] = []): PreviewItem => ({ key: `n:${ci}:${other}`, current: candidate, candidate, uncertain, chosen: null, excluded: [], requiresReview: false });
    const ok = g.linesOf([at(0, "a", exp("unchanged")), at(0, "b", exp("unchanged"))], "current", ["tell"]);
    // P2-1: two answer 照常, one was not asked.
    expect(g.foldedLine(["a", "b", "c"], ok)).toEqual({ tone: "muted", worst: null, count: 1, total: 3, unconfirmed: 1 });
    expect(w.foldedWords(t as never, g.foldedLine(["a", "b", "c"], ok)!)).toBe(`${fx.catalog["work-modes.graph.uncertain"]} 1/3`);
    expect(w.foldedWords(t as never, g.foldedLine(["a", "b"], ok)!)).toBeNull();
    const held = g.linesOf([at(0, "a", exp("hold")), at(0, "b", exp("unchanged"))], "current", ["tell"]);
    expect(g.foldedLine(["a", "b", "c"], held)).toMatchObject({ tone: "warn", count: 1, unconfirmed: 1 });
    expect(w.foldedWords(t as never, g.foldedLine(["a", "b", "c"], held)!)).toBe(`${fx.catalog["work-modes.effect.hold"]} 1/3 · ${fill(fx.catalog["work-modes.graph.unconfirmedN"]!, { n: 1 })}`);
    // P3-1: one channel not allowed, six refused — every channel is closed, each said with its count.
    const chans = ["delegate", "followUp", "reopen", "retry", "coordinate", "join", "reassign"];
    const closed = g.linesOf([at(0, "e", exp("unchanged", "denied")), ...chans.slice(1).map((_, i) => at(i + 1, "e", exp("reject")))], "current", chans).get("e")!;
    expect(closed.count).toBe(7);
    expect(w.lineWords(t as never, closed, null)).toBe(`${fx.catalog["work-modes.gate.denied"]} 1 · ${fx.catalog["work-modes.effect.reject"]} 6`);
    // P3-2: held on one channel, unsettled on another — 待确认 is said too.
    const mixed = g.linesOf([at(0, "f", exp("hold")), at(1, "f", null), at(2, "f", exp("unchanged"))], { version: 2 }, chans).get("f")!;
    expect(w.lineWords(t as never, mixed, null)).toBe(`${fx.catalog["work-modes.effect.hold"]} 1/3 · ${fill(fx.catalog["work-modes.graph.unconfirmedN"]!, { n: 1 })}`);
  });

  it("review r49 P3-4: lines' words move along their lines to keep clear of one another", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const w = g.labelWidth("工作类 · 拒绝 7/7");
    const area = (p: { x: number; y: number }[]) => { let sum = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) sum += Math.max(0, w - Math.abs(p[i]!.x - p[j]!.x)) * Math.max(0, 20 - Math.abs(p[i]!.y - p[j]!.y)); return sum; };
    // Two long lines side by side: the second label moves clear of the first.
    const two = [0, 6].map((dy, i) => ({ key: `l${i}`, a: { x: 100, y: 300 }, b: { x: 800, y: 300 + dy }, width: w }));
    const placed2 = g.placeLabels(two, 26);
    expect(area(two.map((i) => placed2.get(i.key)!))).toBe(0);
    // A fan of five close lines: far less covered than all at the usual place.
    const fan = [0, 5, 10, 15, 20].map((dy, i) => ({ key: `f${i}`, a: { x: 300, y: 300 }, b: { x: 620, y: 300 + dy }, width: w }));
    const usual = fan.map((i) => ({ x: i.a.x + (i.b.x - i.a.x) * 0.6, y: i.a.y + (i.b.y - i.a.y) * 0.6 }));
    const placed = g.placeLabels(fan, 26);
    expect(area(fan.map((i) => placed.get(i.key)!))).toBeLessThan(area(usual) / 2);
  });

  it("a line over several channels is drawn as its weightiest answer, with how many channels give it", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const exp = (effect: string, gate = "eligible") => ({ original: { gate, code: null, wake: true, ifBusyFail: false, canQuiet: true }, effect, reasons: [], versions: [], hits: [], pools: [], join: null, escalation: null });
    const at = (ci: number, other: string, candidate: ReturnType<typeof exp>, current = candidate): PreviewItem => ({ key: `n:${ci}:${other}`, current, candidate, uncertain: [], chosen: null, excluded: [], requiresReview: false });
    const lines = g.linesOf([at(0, "b", exp("unchanged")), at(1, "b", exp("hold"), exp("unchanged")), at(2, "b", exp("unchanged")), at(0, "c", exp("unchanged"))], "current", ["delegate", "followUp", "reopen"]);
    expect(lines.get("b")).toMatchObject({ total: 3, count: 1, changed: true, worst: { effect: "hold", channel: "followUp", tone: "warn" } });
    expect(lines.get("c")).toMatchObject({ total: 1, count: 1, changed: false, worst: { tone: "ok" } });
  });

  it("a pair's own rules; a new one is received by the target, for the channels shown, after the others; relations and folding", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    const policy: Policy = {
      schema: 1, id: "p", name: "p", nodes: [],
      rules: [
        { id: "ab", name: "ab", enabled: true, direction: "receive", source: { session: { host: "h", id: "a" } }, target: { session: { host: "h", id: "b" } }, priority: 0, order: 4, when: {}, then: { delivery: "hold" } },
        { id: "ba", name: "ba", enabled: true, direction: "receive", source: { session: { host: "h", id: "b" } }, target: { session: { host: "h", id: "a" } }, priority: 0, order: 1, when: {}, then: { delivery: "hold" } },
        { id: "rel", name: "rel", enabled: true, direction: "send", source: "any", target: { relation: "otherProject" }, priority: 0, order: 2, when: {}, then: { delivery: "reject" } },
      ],
    };
    expect(g.pairRules(policy, "h", "a", "b").map((r) => r.id)).toEqual(["ab"]);
    expect(g.pairRules(policy, "other", "a", "b")).toEqual([]);
    const made = g.pairRule(policy, "h", "b", "c", "b → c", ["delegate", "tell"]);
    expect(made).toMatchObject({ direction: "receive", source: { session: { host: "h", id: "b" } }, target: { session: { host: "h", id: "c" } }, order: 5, when: { channels: ["delegate", "tell"] }, then: { wake: "quiet" }, enabled: true });
    expect(policy.rules.some((r) => r.id === made.id)).toBe(false);
    expect(g.relationRules(policy, "otherProject").map((r) => r.id)).toEqual(["rel"]);
    expect(g.relationRules(policy, "remote")).toEqual([]);
    expect(g.aggregateRefused("externalIsolation")).toBe(true);
    expect(g.aggregateRefused("focus")).toBe(false);
    const ids = Array.from({ length: g.FOLD + 1 }, (_, i) => `m${i}`);
    expect(g.foldMembers(ids, new Set(["m3"]), false)).toEqual({ shown: ["m3"], folded: ids.filter((id) => id !== "m3") });
    expect(g.foldMembers(ids, new Set(["m3"]), true).folded).toEqual([]);
    expect(g.foldMembers(ids.slice(0, g.FOLD), new Set(), false).folded).toEqual([]);
  });

  it("symbols in order of weight; the Director seat's state shows on the Director; a member's own default is not an exception", async () => {
    const g = await import("../src/renderer/src/modules/work-modes/graph");
    expect(g.nodeSymbols({ state: "focus", paused: true, pending: 2, blocked: true })).toEqual(["blocked", "paused", "pending", "focus"]);
    // The member's own isolation is never covered by 被构筑拒绝 (it depends on who is selected).
    expect(g.nodeSymbols({ state: "isolation", paused: false, pending: 0, blocked: true })).toEqual(["isolation", "blocked"]);
    expect(g.nodeSymbols({ state: "externalIsolation", paused: false, pending: 0, blocked: true })).toEqual(["externalIsolation", "blocked"]);
    expect(g.nodeSymbols({ state: "isolation", paused: false, pending: 0, blocked: false })).toEqual(["isolation"]);
    expect(g.nodeSymbols({ state: "something_new", paused: false, pending: null, blocked: false })).toEqual([]);
    const policy: Policy = {
      schema: 1, id: "p", name: "p",
      nodes: [{ subject: "director", state: "focus" }, { subject: { session: "b" }, state: "isolation" }],
      rules: [
        { id: "node.a.receive", name: "a", enabled: true, direction: "receive", source: "any", target: { session: { host: "h", id: "a" } }, priority: 0, order: 0, when: {}, then: { wake: "quiet" } },
        { id: "x", name: "x", enabled: true, direction: "send", source: { session: { host: "h", id: "a" } }, target: "any", priority: 0, order: 1, when: {}, then: { wake: "quiet" } },
        { id: "y", name: "y", enabled: true, direction: "send", source: { session: { host: "other", id: "a" } }, target: "any", priority: 0, order: 2, when: {}, then: { wake: "quiet" } },
      ],
    };
    expect(g.memberState(policy, "a", true)).toEqual({ state: "focus", seat: true });
    expect(g.memberState(policy, "a", false)).toEqual({ state: null, seat: false });
    expect(g.memberState(policy, "b", true)).toEqual({ state: "isolation", seat: false });
    expect(g.memberRules(policy, "h", "a").map((r) => r.id)).toEqual(["x"]);
  });
});
