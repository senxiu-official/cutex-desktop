// @vitest-environment jsdom
// 主人变量 (cutex ownerVariables, owner 2026-12-15), renderer side:
// - the list: the value an agent there reads and where it comes from; a 是 / 否 switch writes at the view's own level with
//   the read revision, and 撤销 puts that level back; 恢复继承 removes the level (also undoable); a stale revision reads the
//   store again and says so with its code;
// - the editor: save says why it cannot act; a new variable is defined, then its value set (notify passed on);
// - the project part's switch writes the project's switch;
// - the reminder in a conversation: cutex's own row in the interface language, an agent's copy stays a message; a reminder
//   not received yet sits after the turn that had started when it was set.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

let catalog: Record<string, string> = {};
let zhCNWords: Record<string, string> | null = null;
const term = (zh: string, en: string) => (catalog === zhCNWords ? zh : en);
const fill = (text: string, vars?: Record<string, unknown>) =>
  text
    .replace(/{{owner}}/g, term("主人", "owner")).replace(/{{Owner}}/g, term("主人", "Owner")).replace(/{{agent}}/g, term("智能体", "agent")).replace(/{{director}}/g, term("主管", "Director"))
    .replace(/\{(\w+)\}/g, (all, name: string) => (vars && name in vars ? String(vars[name]) : all));

const fx = vi.hoisted(() => ({
  view: null as unknown,
  writes: [] as unknown[][],
  reads: 0,
  writeResult: null as unknown,
  notices: [] as unknown[],
  undo: [] as { text: string; undo: () => unknown }[],
  toasts: [] as string[],
  connected: true,
  /** Queued refusals: the next call of that method answers this instead. */
  fail: [] as { method: string; result: unknown }[],
  /** Set: the next store read waits on this (a late reply). */
  readGate: null as null | Promise<unknown>,
  noticesGate: null as null | Promise<unknown>,
  hostEvent: null as null | ((e: unknown) => void),
  hostListeners: new Set<(e: unknown) => void>(),
  /** Writes change the stored values the way cutex does (set / clear / inherit at their scope). */
  apply: false,
  /** Set: writes and edits wait on this before answering (a save on its way). */
  hold: undefined as undefined | Promise<void>,
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  // Every host-event listener hears the event (the store's reminder cue, and others such as the profile look that
  // subscribe once a part they draw is shown): a later subscriber must not take the store's place.
  bridge: { on: (name: string, fn: (e: unknown) => void) => {
    if (name !== "hostEvent") return () => {};
    fx.hostListeners.add(fn);
    fx.hostEvent = (e) => { for (const l of fx.hostListeners) l(e); };
    return () => void fx.hostListeners.delete(fn);
  } },
}));
const result = (method: string, arg: unknown) => {
  fx.writes.push([method, arg]);
  const queued = fx.fail.findIndex((x) => x.method === method);
  if (queued >= 0) return fx.fail.splice(queued, 1)[0]!.result;
  const r = fx.writeResult as { ok: boolean } | null;
  if (r) { fx.writeResult = null; return r; }
  const w = arg as { expectedRevision: number };
  const v = fx.view as { revision: number };
  fx.view = { ...v, revision: w.expectedRevision + 1 };
  if (fx.apply && method === "write") {
    const { key, scope, action, value, expiresAt } = arg as { key: string; scope: Record<string, unknown>; action: string; value?: unknown; expiresAt?: string | null };
    const same = (o: Record<string, unknown>) => JSON.stringify(o) === JSON.stringify(scope);
    const view = fx.view as { values: { key: string; scope: Record<string, unknown> }[] };
    const rest = view.values.filter((r) => !(r.key === key && same(r.scope)));
    const rev = w.expectedRevision + 1;
    const values = action === "inherit" ? rest : [...rest, { key, scope, value: action === "clear" ? null : value, expiresAt: action === "clear" ? null : (expiresAt ?? null), updatedAt: T0, revision: rev }];
    fx.view = { ...view, values };
  }
  // An edit changes the definition, as the host's answer does.
  if (method === "edit") {
    const { key, expectedRevision: _r, ...fields } = arg as { key: string; expectedRevision: number };
    const view = fx.view as { definitions: { key: string }[] };
    fx.view = { ...view, definitions: view.definitions.map((d) => (d.key === key ? { ...d, ...fields } : d)) };
  }
  return { ok: true, value: fx.view };
};
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => ({
    ownerVariables: async () => {
      fx.reads++;
      const queued = fx.fail.findIndex((x) => x.method === "read");
      if (queued >= 0) return fx.fail.splice(queued, 1)[0]!.result;
      if (fx.readGate) { const gate = fx.readGate; fx.readGate = null; return gate; }
      return { ok: true, value: fx.view };
    },
    ownerVariablesSettings: async (p: unknown) => result("settings", p),
    ownerVariableDefine: async (p: unknown) => result("define", p),
    ownerVariableWrite: async (p: unknown) => { if (fx.hold) await fx.hold; return result("write", p); },
    ownerVariableEdit: async (key: string, p: unknown) => { if (fx.hold) await fx.hold; return result("edit", { key, ...(p as object) }); },
    ownerVariableDelete: async (key: string, expectedRevision: number) => result("delete", { key, expectedRevision }),
    ownerVariableRestore: async (key: string, p: unknown) => result("restore", { key, ...(p as object) }),
    ownerVariableNotices: async () => {
      if (fx.noticesGate) { const gate = fx.noticesGate; fx.noticesGate = null; return gate; }
      return { ok: true, value: { items: fx.notices, nextBefore: null } };
    },
  }),
}));
const sidebar = {
  active: [{ cutexSessionId: "alden", displayName: "Alden" }, { cutexSessionId: "mika", displayName: "Mika" }], retired: [],
  projects: { projects: [{ project_id: "p1", presentation: { display_name: "桌面" } }, { project_id: "p0", presentation: { display_name: "旧项目" } }] },
  hostRows: { alden: { projectId: "p1" }, mika: { projectId: null } },
};
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostData: () => ({ daemon: { kind: fx.connected ? "connected" : "offline" }, features: new Set(["owner-variables"]), sidebar }) }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => fill(catalog[key] ?? key, vars), locale: catalog === zhCNWords ? "zh-CN" : "en" }) }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: (text: string, undo: () => unknown) => fx.undo.push({ text, undo }) }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (text: string) => fx.toasts.push(text) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {} } } }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: () => true, sideOpen: vi.fn() }));
const timelines = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("../src/renderer/src/lib/statusItemsView", async (original) => ({ ...(await original<object>()), useSessionTimeline: () => timelines.current }));

const { timelineFromThreadRead } = await import("../src/renderer/src/lib/timeline");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { zhCN: moduleZh } = await import("../src/renderer/src/modules/owner-variables/i18n");
const { en: moduleEn } = await import("../src/renderer/src/modules/owner-variables/i18n.en");
const { VariableList } = await import("../src/renderer/src/modules/owner-variables/VariableList");
const { OwnerVariablesProjectPart, OwnerVariableNoticesAttachment } = await import("../src/renderer/src/modules/owner-variables/Views");
const { OwnerVariablesGutter } = await import("../src/renderer/src/modules/owner-variables/Views");
const { useOverlayState, closeMenu } = await import("../src/renderer/src/lib/contextMenu");
const store = await import("../src/renderer/src/modules/owner-variables/store");
const { useOwnerVariablesStore, loadOwnerVariables, dropOwnerVariablesHost } = store;
const { useApp } = await import("../src/renderer/src/store");
const { hostFeatureSet } = await import("../src/shared/users");
const { default: ownerVariablesModule } = await import("../src/renderer/src/modules/owner-variables/index");
/** The host "h" (not the focus host) with this feature set. */
const hostFeatures = (features: ReadonlySet<string>) => useApp.setState({ byHost: { ...useApp.getState().byHost, h: { ...(useApp.getState().byHost as Record<string, object>).h, features } } } as never);
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => (resolve = r)); return { promise, resolve }; };
const ZH = { ...zhCN, ...moduleZh } as Record<string, string>;
const EN = { ...en, ...moduleEn } as Record<string, string>;
zhCNWords = ZH;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// These order assertions use pinyin. Pin only the default locale for this test so
// the real byName comparator, including its key tie-breaker, still runs.
function useChineseCollation() {
  const compare = String.prototype.localeCompare;
  const spy = vi.spyOn(String.prototype, "localeCompare").mockImplementation(function (this: string, other, locales, options) {
    return compare.call(this, other, locales ?? "zh-CN", options);
  });
  onTestFinished(() => spy.mockRestore());
}

const T0 = "2026-12-14T00:00:00Z";
const seed = () => ({
  revision: 5, enabled: false, enabledProjectIds: ["p1"],
  definitions: [
    { key: "extra_checks", name: "加跑检查", description: "为是时加跑兼容性检查", type: "boolean", options: [] },
    { key: "style", name: "报告详略", description: "交付报告的写法", type: "enum", options: ["简短", "详细"] },
  ],
  values: [
    { key: "extra_checks", scope: { kind: "global" }, value: true, expiresAt: null, updatedAt: T0, revision: 1 },
    { key: "style", scope: { kind: "project", projectId: "p1" }, value: "详细", expiresAt: null, updatedAt: T0, revision: 2 },
  ],
});
const NOTICE = "Owner variable `extra_checks` was set. Read it with owner_variable before relying on it.";

describe("主人变量", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.view = seed();
    fx.writes = [];
    fx.reads = 0;
    fx.writeResult = null;
    fx.undo = [];
    fx.toasts = [];
    fx.notices = [];
    fx.connected = true;
    fx.fail = [];
    fx.readGate = null;
    fx.noticesGate = null;
    fx.apply = false;
    catalog = ZH;
    hostFeatures(new Set(["owner-variables"]));
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const view = () => useOwnerVariablesStore.getState().views.h!.value!;
  // A variable not in effect is folded under 「另有 N 个未生效」: opened first. Its 改在, levels and actions sit under ⋯.
  const row = (key: string) => {
    const find = () => node.querySelector<HTMLElement>(`[data-owner-variable="${key}"]`);
    const rest = node.querySelector<HTMLButtonElement>("[data-owner-variables-rest]");
    if (!find() && rest?.getAttribute("aria-expanded") === "false") flushSync(() => rest.click());
    return find()!;
  };
  const open = (key: string) => {
    const more = row(key).querySelector<HTMLButtonElement>("[data-owner-variable-more]")!;
    if (more.getAttribute("aria-expanded") !== "true") flushSync(() => more.click());
    return row(key);
  };
  // 改在 is a Segmented: its radios in the order its group names.
  const level = (key: string, kind: string) => {
    const at = open(key).querySelector<HTMLElement>("[data-owner-variable-write-at]")!;
    return at.querySelectorAll<HTMLButtonElement>("[role=radio]")[at.dataset.ownerVariableLevelKinds!.split(" ").indexOf(kind)]!;
  };
  const draw = async (ctx: unknown) => { await act(async () => root.render(h(VariableList, { hostId: "h", view: view(), ctx: ctx as never }))); };

  it("an agent's view: each row says where its value comes from; the switch changes the level it comes from (the whole host here), 撤销 names it", async () => {
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(row("extra_checks").dataset.ownerVariableStatus).toBe("set");
    expect(row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-source]")!.dataset.tip).toBe("继承自整台主机");
    expect(row("style").querySelector<HTMLElement>("[data-owner-variable-source]")!.dataset.tip).toBe("继承自项目 桌面");
    // On the row itself a short tag; the full source on hover.
    expect([row("extra_checks"), row("style")].map((r) => r.querySelector("[data-owner-variable-source]")!.textContent)).toEqual(["主机", "项目"]);
    expect(open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!.dataset.ownerVariableWriteAt).toBe("global");
    const sw = row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => sw.click());
    expect(fx.writes[0]).toEqual(["write", { key: "extra_checks", scope: { kind: "global" }, action: "set", value: false, expiresAt: null, expectedRevision: 5 }]);
    expect(fx.writes.some((w) => (w[1] as { scope?: { kind: string } }).scope?.kind === "agent")).toBe(false);
    expect(fx.undo[0]!.text).toBe("已把 加跑检查 在整台主机设为否");
  });

  // Owner 2026-12-17: 「我在 agent A 关闭项目变量1，B 还是开着的，居然是断掉了 A 变量的继承」.
  it("a project's value switched off in agent A's conversation: the project's value changes, A and B both read 否, A gets no value of its own", async () => {
    fx.view = { ...seed(), values: [...seed().values, { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: true, expiresAt: null, updatedAt: T0, revision: 3 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-source]")!.dataset.tip).toBe("继承自项目 桌面");
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    const write = fx.writes.find((w) => w[0] === "write")![1] as { key: string; scope: { kind: string; projectId?: string }; value: boolean };
    expect(write).toMatchObject({ key: "extra_checks", scope: { kind: "project", projectId: "p1" }, action: "set", value: false });
    expect(fx.undo[0]!.text).toBe("已把 加跑检查 在项目 桌面设为否");
    // What the host stores after that write: A and B (both in p1) read 否, and A has no value of its own.
    const { resolveOwnerVariable } = await import("@cutex-desktop/cutex-client/ownerVariables");
    const after = { ...(fx.view as ReturnType<typeof seed>), values: (fx.view as ReturnType<typeof seed>).values.map((v) => (v.key === "extra_checks" && v.scope.kind === "project" ? { ...v, value: false } : v)) };
    const def = after.definitions.find((d) => d.key === "extra_checks")!;
    for (const sessionId of ["alden", "bob"]) {
      const r = resolveOwnerVariable(after as never, def as never, { kind: "agent", sessionId, projectId: "p1" }, Date.parse(T0));
      expect(r.record?.value).toBe(false);
      expect(r.ownRecord).toBeNull();
    }
  });

  it("independent review: unedited value and expiry follow the new target", async () => {
    const b = seed();
    b.values[0]!.value = false;
    const p = { ...b.values[0]!, scope: { kind: "project", projectId: "p1" },
      value: true, expiresAt: "2030-04-05T12:15:00.000Z", revision: 3 };
    fx.view = { ...b, values: [...b.values, p] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
    const e = node.querySelector<HTMLElement>("[data-owner-variable-editor-for]")!;
    const radio = (s: string) => [...e.querySelectorAll<HTMLButtonElement>("[role=radio]")].find(b => b.textContent === s)!;
    await act(async () => radio("整台主机").click());
    expect(radio("否").getAttribute("aria-checked")).toBe("true");
    expect(radio("长期").getAttribute("aria-checked")).toBe("true");
    await act(async () => e.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    expect(fx.writes).toEqual([]);
  });

  it("independent review: a retry must not pin the old inherited value", async () => {
    fx.apply = true;
    const b = seed();
    b.values[0]!.value = false;
    fx.view = b;
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => level("extra_checks", "project").click());
    await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
    const e = node.querySelector<HTMLElement>("[data-owner-variable-editor-for]")!;
    const today = [...e.querySelectorAll<HTMLButtonElement>("[role=radio]")].find(b => b.textContent === "今天结束")!;
    await act(async () => today.click());
    fx.view = { ...b, revision: 6, values: [{ ...b.values[0], value: true, revision: 6 }, b.values[1]] };
    fx.fail.push({ method: "write", result: { ok: false, code: "owner_variable_revision_conflict", message: "reread" } });
    await act(async () => e.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    expect(fx.writes).toHaveLength(1);
  });

  // Review 2026-12-18 r3, the invariant as a matrix: start target × the target switched to (本智能体 / 单个智能体 /
  // 项目 / 整台主机) × whether that target has its own record × what the owner changed (nothing / value / expiry / both).
  // The expected form and write are worked out here from the stored records alone (not with the code under test): what
  // is written is exactly what the form showed — the level, the value, the expiry (the exact stored time when untouched).
  describe("editor target matrix", () => {
    type Tgt = "here" | "mika" | "project" | "global";
    const SCOPE: Record<Tgt, Record<string, unknown>> = {
      here: { kind: "agent", sessionId: "alden", projectId: "p1" }, mika: { kind: "agent", sessionId: "mika" },
      project: { kind: "project", projectId: "p1" }, global: { kind: "global" },
    };
    // Each level's chain for an agent in it (mika has no project).
    const CHAIN: Record<Tgt, Tgt[]> = { here: ["here", "project", "global"], mika: ["mika", "global"], project: ["project", "global"], global: ["global"] };
    const START_AT = "2031-01-02T03:04:05.678Z"; // the start level's own (true, timed)
    const OWN_AT = "2030-04-05T12:15:30.500Z"; // the switched-to level's own (false, timed; seconds kept)
    const rec = (t: Tgt, value: boolean, expiresAt: string | null, revision: number) => ({ key: "extra_checks", scope: SCOPE[t], value, expiresAt, updatedAt: T0, revision });
    const cases: [Tgt, Tgt, boolean, "none" | "value" | "expiry" | "both"][] = [];
    for (const from of ["here", "project", "global"] as Tgt[]) for (const to of ["here", "mika", "project", "global"] as Tgt[])
      for (const own of [true, false]) for (const edit of ["none", "value", "expiry", "both"] as const) if (!(from === to && !own)) cases.push([from, to, own, edit]);

    it.each(cases)("%s → %s (own record there: %s), changed: %s", async (from, to, ownThere, edit) => {
      // The whole host holds 否 (长期) unless it is one of the two levels; the start level holds 是 until START_AT.
      const records = new Map<Tgt, ReturnType<typeof rec>>();
      records.set("global", rec("global", false, null, 1));
      records.set(from, rec(from, true, START_AT, 2));
      if (ownThere && to !== from) records.set(to, rec(to, false, OWN_AT, 3));
      if (!ownThere && to === "global") records.delete("global");
      if (!ownThere && to !== from && records.has(to)) records.delete(to);
      fx.view = { ...seed(), revision: 9, values: [...records.values(), seed().values[1]!] };
      dropOwnerVariablesHost("h");
      await loadOwnerVariables("h");
      await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
      const fromKind = from === "here" ? "agent" : from;
      await act(async () => level("extra_checks", fromKind).click());
      await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const e = node.querySelector<HTMLElement>("[data-owner-variable-editor-for=extra_checks]")!;
      const radio = (s: string) => [...e.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === s);
      const checked = (s: string) => radio(s)?.getAttribute("aria-checked") === "true";
      // Switch.
      if (to === "mika") {
        if (!checked("本智能体") && !checked("单个智能体")) await act(async () => (radio("本智能体") ?? radio("单个智能体"))!.click());
        await act(async () => e.querySelector<HTMLButtonElement>("[data-testid=owner-variable-agent]")!.click());
        const mika = [...document.querySelectorAll<HTMLElement>("[role=listbox] [role=option]")].find((o) => /Mika/.test(o.textContent ?? ""))!;
        await act(async () => mika.click());
      } else if (to !== from) await act(async () => radio({ here: "本智能体", project: "项目", global: "整台主机" }[to])!.click());
      // The form shows what the target holds: its own record, else what it inherits (worked out from the records).
      const own = records.get(to) ?? null;
      const inherited = CHAIN[to].map((l) => records.get(l)).find(Boolean) ?? null;
      const shownValue = inherited ? inherited.value : null;
      const timed = !!own && own.expiresAt !== null;
      expect(checked("是"), "是").toBe(shownValue === true);
      expect(checked("否"), "否").toBe(shownValue === false);
      expect(checked("长期"), "长期").toBe(!timed);
      expect(checked("指定时间"), "指定时间").toBe(timed);
      // The owner's change at the target.
      const value = edit === "value" || edit === "both" ? !shownValue : shownValue;
      if (edit === "value" || edit === "both") await act(async () => radio(value ? "是" : "否")!.click());
      if (edit === "expiry" || edit === "both") await act(async () => radio(timed ? "长期" : "今天结束")!.click());
      await act(async () => e.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
      await flush();
      const writes = fx.writes.filter((w) => w[0] === "write");
      // Nothing changed, or no value anywhere to keep with a new expiry (未设置: the owner picks one first): nothing sent.
      if (edit === "none" || value === null) return expect(writes).toEqual([]);
      expect(writes).toHaveLength(1);
      const w = writes[0]![1] as { key: string; scope: unknown; action: string; value: unknown; expiresAt: string | null };
      expect(w).toMatchObject({ key: "extra_checks", scope: SCOPE[to], action: "set", value });
      if (edit === "value") expect(w.expiresAt).toBe(timed ? own!.expiresAt : null);
      else if (timed) expect(w.expiresAt).toBeNull();
      else expect(Date.parse(w.expiresAt!)).toBeGreaterThan(Date.now());
    });
  });

  it("r3: a change made before picking another target is dropped and said so; the form reads the new target", async () => {
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    await act(async () => level("extra_checks", "global").click());
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
    const e = node.querySelector<HTMLElement>("[data-owner-variable-editor-for=extra_checks]")!;
    const radio = (s: string) => [...e.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === s)!;
    // Inline, the editor is a card of its own (review r3 P3: the default frame went missing).
    expect(e.className).toContain("rounded-lg");
    await act(async () => radio("否").click());
    await act(async () => radio("今天结束").click());
    expect(e.querySelector("[data-owner-variable-retargeted]")).toBeNull();
    await act(async () => radio("项目").click());
    expect(e.querySelector("[data-owner-variable-retargeted]")!.textContent).toBe("已按新范围重新读取值和期限，之前的改动没有带过去");
    // The project inherits the whole host's 是 (长期): nothing changed, nothing to save.
    expect(radio("是").getAttribute("aria-checked")).toBe("true");
    expect(radio("长期").getAttribute("aria-checked")).toBe("true");
    expect(e.querySelector<HTMLElement>("[data-owner-variable-save]")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("r3 P3: there and back keeps the stored expiry to the millisecond; a value change sends it as stored", async () => {
    const at = "2030-04-05T12:15:59.999Z";
    fx.view = { ...seed(), values: [...seed().values, { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: true, expiresAt: at, updatedAt: T0, revision: 3 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
    const e = node.querySelector<HTMLElement>("[data-owner-variable-editor-for=extra_checks]")!;
    const radio = (s: string) => [...e.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === s)!;
    await act(async () => radio("整台主机").click());
    await act(async () => radio("项目").click());
    await act(async () => e.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    expect(fx.writes).toEqual([]);
    await act(async () => radio("否").click());
    await act(async () => e.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    expect(fx.writes.at(-1)![1]).toMatchObject({ scope: { kind: "project", projectId: "p1" }, action: "set", value: false, expiresAt: at });
  });

  it("r3 P2: the target's record removed elsewhere — 用最新值 reads what it now inherits; an expiry-only change then writes that", async () => {
    fx.apply = true;
    const b = seed();
    b.values[0]!.value = false;
    fx.view = { ...b, values: [...b.values, { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: true, expiresAt: null, updatedAt: T0, revision: 3 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
    const e = () => node.querySelector<HTMLElement>("[data-owner-variable-editor-for=extra_checks]")!;
    const radio = (s: string) => [...e().querySelectorAll<HTMLButtonElement>("[role=radio]")].find((x) => x.textContent === s)!;
    await act(async () => radio("今天结束").click());
    // Another device removes the project's record: the editor stops on it.
    fx.view = { ...b, revision: 6 };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    expect(e().querySelector("[data-owner-variable-conflict=value]")).not.toBeNull();
    expect(e().querySelector<HTMLElement>("[data-owner-variable-save]")!.getAttribute("aria-disabled")).toBe("true");
    await act(async () => e().querySelector<HTMLButtonElement>("[data-owner-variable-conflict=value] [data-owner-variable-take]")!.click());
    expect(radio("否").getAttribute("aria-checked")).toBe("true");
    await act(async () => radio("今天结束").click());
    await act(async () => e().querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    const writes = fx.writes.filter((w) => w[0] === "write");
    expect(writes).toHaveLength(1);
    expect(writes[0]![1]).toMatchObject({ scope: { kind: "project", projectId: "p1" }, action: "set", value: false });
  });

  it("改在 本智能体 is the only way to a value for this agent alone; then the row says so and 恢复继承 removes it in one click", async () => {
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    await act(async () => level("extra_checks", "agent").click());
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    expect(fx.writes[0]![1]).toMatchObject({ scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, action: "set", value: false });
    expect(fx.undo[0]!.text).toBe("已把 加跑检查 在Alden（在桌面）设为否");
    // The value left on A by the earlier write: 本智能体单独设置 stands out, 恢复继承 right beside it.
    fx.view = { ...seed(), revision: 7, values: [...seed().values, { key: "extra_checks", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: false, expiresAt: null, updatedAt: T0, revision: 6 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await act(async () => root.unmount());
    root = createRoot(node);
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-source]")!.dataset.tip).toBe("本智能体单独设置");
    expect(open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!.dataset.ownerVariableWriteAt).toBe("agent");
    fx.writes = [];
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-to-inherit]")!.click());
    expect(fx.writes[0]).toEqual(["write", { key: "extra_checks", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, action: "inherit", expectedRevision: 7 }]);
  });

  it("no value anywhere: a change goes to the project (the whole host for an agent without one); 改在 shows no 项目 then", async () => {
    fx.view = { ...seed(), values: [] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!.dataset.ownerVariableWriteAt).toBe("project");
    await act(async () => root.unmount());
    root = createRoot(node);
    await draw({ kind: "agent", sessionId: "mika", projectId: null });
    const at = open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!;
    expect(at.dataset.ownerVariableWriteAt).toBe("global");
    expect(at.dataset.ownerVariableLevelKinds).toBe("agent global");
    expect([...at.querySelectorAll<HTMLElement>("[role=radio]")].map((b) => [b.textContent, b.getAttribute("aria-checked")])).toEqual([["本智能体", "false"], ["整台主机", "true"]]);
  });

  it("各层取值: every level's own value (未设置 / 已清除 / value and expiry); 继承 and 清除 act on that level alone", async () => {
    fx.view = { ...seed(), values: [
      { key: "extra_checks", scope: { kind: "global" }, value: true, expiresAt: null, updatedAt: T0, revision: 1 },
      { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: null, expiresAt: null, updatedAt: T0, revision: 2 },
    ] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(row("extra_checks").querySelector("[data-owner-variable-levels]")).toBeNull();
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
    const levels = [...open("extra_checks").querySelectorAll<HTMLElement>("[data-owner-variable-level-row]")];
    expect(levels.map((l) => [l.dataset.ownerVariableLevelRow, l.dataset.ownerVariableLevelValue])).toEqual([["agent", "unset"], ["project", "cleared"], ["global", "true"]]);
    expect(levels.map((l) => l.textContent)).toEqual([expect.stringContaining("未设置"), expect.stringContaining("已清除"), expect.stringContaining("是")]);
    // 未设置: nothing to inherit; 已清除: nothing to clear.
    expect(levels[0]!.querySelector("[data-owner-variable-level-inherit]")).toBeNull();
    expect(levels[1]!.querySelector("[data-owner-variable-level-clear]")).toBeNull();
    await act(async () => levels[1]!.querySelector<HTMLButtonElement>("[data-owner-variable-level-inherit]")!.click());
    expect(fx.writes[0]).toEqual(["write", { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, action: "inherit", expectedRevision: 5 }]);
    expect(fx.undo[0]!.text).toBe("加跑检查 在项目 桌面已恢复继承");
    await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-level-clear=global]")!.click());
    expect(fx.writes[1]![1]).toMatchObject({ key: "extra_checks", scope: { kind: "global" }, action: "clear" });
  });

  // Review P1 (44f887a4b): 关 for A alone → 恢复继承 → 关 again with the panel still open went to A alone again.
  it("关 (本智能体) → 恢复继承 → 再关 → 再开, one panel: each write's level, 改在 and 撤销 agree; A and B read as expected", async () => {
    const { resolveOwnerVariable } = await import("@cutex-desktop/cutex-client/ownerVariables");
    fx.apply = true;
    fx.view = { ...seed(), values: [{ key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: true, expiresAt: null, updatedAt: T0, revision: 1 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    const A = { kind: "agent", sessionId: "alden", projectId: "p1" } as const;
    const reads = () => (["alden", "bob"] as const).map((sessionId) => {
      const v = fx.view as ReturnType<typeof seed>;
      return resolveOwnerVariable(v as never, v.definitions.find((d) => d.key === "extra_checks")! as never, { kind: "agent", sessionId, projectId: "p1" }, Date.parse(T0)).record?.value ?? null;
    });
    const agentRecord = () => (fx.view as ReturnType<typeof seed>).values.some((v) => v.key === "extra_checks" && v.scope.kind === "agent");
    // The panel stays open: the same list re-rendered with the store's latest view after each write.
    const redraw = () => draw(A);
    const lastWrite = () => fx.writes.filter((w) => w[0] === "write").at(-1)![1] as { scope: { kind: string }; action: string; value?: unknown };
    const writeAt = () => open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!.dataset.ownerVariableWriteAt;
    const toggle = () => act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    await redraw();
    expect(writeAt()).toBe("project");
    // 1. 关, 改在 本智能体.
    await act(async () => level("extra_checks", "agent").click());
    expect(writeAt()).toBe("agent");
    await toggle();
    expect(lastWrite()).toMatchObject({ scope: { kind: "agent" }, action: "set", value: false });
    expect(fx.undo.at(-1)!.text).toBe("已把 加跑检查 在Alden（在桌面）设为否");
    expect(reads()).toEqual([false, true]);
    await redraw();
    expect(writeAt()).toBe("agent");
    // 2. 恢复继承 (A's own value removed).
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-to-inherit]")!.click());
    expect(lastWrite()).toMatchObject({ scope: { kind: "agent" }, action: "inherit" });
    expect(fx.undo.at(-1)!.text).toBe("加跑检查 在Alden（在桌面）已恢复继承");
    expect(reads()).toEqual([true, true]);
    await redraw();
    // The source moved back to the project: 改在 follows it, the earlier pick is gone.
    expect(writeAt()).toBe("project");
    // 3. 再关: the project's value, for A and B.
    await toggle();
    expect(lastWrite()).toMatchObject({ scope: { kind: "project" }, action: "set", value: false });
    expect(fx.undo.at(-1)!.text).toBe("已把 加跑检查 在项目 桌面设为否");
    expect(reads()).toEqual([false, false]);
    expect(agentRecord()).toBe(false);
    await redraw();
    expect(writeAt()).toBe("project");
    // 4. 再开.
    await toggle();
    expect(lastWrite()).toMatchObject({ scope: { kind: "project" }, action: "set", value: true });
    expect(fx.undo.at(-1)!.text).toBe("已把 加跑检查 在项目 桌面设为是");
    expect(reads()).toEqual([true, true]);
    expect(agentRecord()).toBe(false);
  });

  // Review P2: with 改在 项目 the control showed and switched A's own value.
  it("改在 项目 while A has its own value: the control shows and switches the project's value (both ways, enum too, expiry kept); A's value untouched", async () => {
    fx.apply = true;
    const later = "2099-01-01T00:00:00Z";
    fx.view = { ...seed(), values: [
      { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: true, expiresAt: later, updatedAt: T0, revision: 1 },
      { key: "extra_checks", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: false, expiresAt: null, updatedAt: T0, revision: 2 },
      { key: "style", scope: { kind: "project", projectId: "p1" }, value: "简短", expiresAt: null, updatedAt: T0, revision: 3 },
      { key: "style", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: "详细", expiresAt: null, updatedAt: T0, revision: 4 },
    ] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    const A = { kind: "agent", sessionId: "alden", projectId: "p1" } as const;
    await draw(A);
    const sw = () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!;
    expect(sw().getAttribute("aria-checked")).toBe("false");
    await act(async () => level("extra_checks", "project").click());
    expect(sw().getAttribute("aria-checked")).toBe("true");
    expect(open("extra_checks").querySelector("[data-owner-variable-reads-here]")!.textContent).toBe("本智能体读到：否");
    await act(async () => sw().click());
    expect(fx.writes.at(-1)![1]).toMatchObject({ key: "extra_checks", scope: { kind: "project", projectId: "p1" }, action: "set", value: false, expiresAt: later });
    await draw(A);
    expect(sw().getAttribute("aria-checked")).toBe("false");
    await act(async () => sw().click());
    expect(fx.writes.at(-1)![1]).toMatchObject({ scope: { kind: "project" }, action: "set", value: true });
    expect(fx.undo.at(-1)!.text).toBe("已把 加跑检查 在项目 桌面设为是");
    // The enum: the project's own pick shows; choosing 详细 writes the project.
    await act(async () => level("style", "project").click());
    const select = row("style").querySelector<HTMLSelectElement>("select")!;
    expect(select.value).toBe("简短");
    await act(async () => { select.value = "详细"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fx.writes.at(-1)![1]).toMatchObject({ key: "style", scope: { kind: "project", projectId: "p1" }, action: "set", value: "详细" });
    // A's own values are as they were.
    const own = (fx.view as ReturnType<typeof seed>).values.filter((v) => v.scope.kind === "agent").map((v) => [v.key, v.value]);
    expect(own).toEqual([["extra_checks", false], ["style", "详细"]]);
  });

  // Review P2: on the project page with 改在 整台主机, 清除 went to the host but 恢复继承 to the project.
  it("project page, 改在 整台主机: 清除 and the row end's remove act on the whole host; 撤销 says so; the host page never says 继承", async () => {
    fx.view = { ...seed(), values: [
      { key: "extra_checks", scope: { kind: "global" }, value: true, expiresAt: null, updatedAt: T0, revision: 1 },
      { key: "extra_checks", scope: { kind: "project", projectId: "p1" }, value: false, expiresAt: null, updatedAt: T0, revision: 2 },
    ] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => level("extra_checks", "global").click());
    await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-clear]")!.click());
    expect(fx.writes.at(-1)![1]).toMatchObject({ key: "extra_checks", scope: { kind: "global" }, action: "clear" });
    expect(fx.undo.at(-1)!.text).toBe("已清除 加跑检查 在整台主机的值");
    await draw({ kind: "project", projectId: "p1" });
    const remove = open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-inherit]")!;
    expect(remove.dataset.ownerVariableInherit).toBe("global");
    expect(remove.textContent).toBe("移除设定");
    await act(async () => remove.click());
    expect(fx.writes.at(-1)![1]).toMatchObject({ key: "extra_checks", scope: { kind: "global" }, action: "inherit" });
    expect(fx.undo.at(-1)!.text).toBe("已移除 加跑检查 在整台主机的设定");
    expect(fx.writes.some((w) => (w[1] as { scope?: { kind: string } }).scope?.kind === "project")).toBe(false);
    await act(async () => root.unmount());
    root = createRoot(node);
    await draw({ kind: "global" });
    expect(open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-inherit]")!.textContent).toBe("移除设定");
  });

  it("a change at a wider level than this agent's own value: it says the change does not reach it, with 恢复继承", async () => {
    fx.view = { ...seed(), values: [...seed().values, { key: "extra_checks", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: false, expiresAt: null, updatedAt: T0, revision: 4 }] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await draw({ kind: "agent", sessionId: "alden", projectId: "p1" });
    expect(row("extra_checks").querySelector("[data-owner-variable-shadowed]")).toBeNull();
    await act(async () => level("extra_checks", "project").click());
    const note = row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-shadowed]")!;
    expect(note.textContent).toContain("本智能体已单独设为否，这次修改对它不生效");
    expect(note.querySelector("[data-owner-variable-shadow-inherit]")!.textContent).toBe("恢复继承");
  });

  it("a project's own value: 恢复继承 removes it and 撤销 sets it again; 清除 is offered", async () => {
    await draw({ kind: "project", projectId: "p1" });
    expect(row("style").querySelector<HTMLElement>("[data-owner-variable-name]")!.dataset.tip).toContain("在此设定");
    // A value set at the level shown needs no tag on the row.
    expect(row("style").querySelector("[data-owner-variable-source]")).toBeNull();
    expect(open("style").querySelector("[data-owner-variable-clear]")).not.toBeNull();
    await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-inherit]")!.click());
    expect(fx.writes[0]).toEqual(["write", { key: "style", scope: { kind: "project", projectId: "p1" }, action: "inherit", expectedRevision: 5 }]);
    await act(async () => void (await fx.undo[0]!.undo()));
    expect(fx.writes[1]![1]).toMatchObject({ action: "set", value: "详细", expiresAt: null });
  });

  // Owner 2026-12-17: 「这个 UI 太丑了，而且空间利用率极低」 / 「变量多了怎么办」.
  describe("compact list", () => {
    const many = () => {
      const base = seed();
      const extra = Array.from({ length: 6 }, (_, i) => ({ key: `v${i}`, name: `变量${i}`, description: i === 3 ? "夜间排队完整构建" : "", type: "boolean", options: [] }));
      return { ...base, definitions: [...base.definitions, ...extra], values: [
        ...base.values,
        { key: "v0", scope: { kind: "global" }, value: true, expiresAt: null, updatedAt: T0, revision: 3 },
        { key: "v1", scope: { kind: "project", projectId: "p1" }, value: null, expiresAt: null, updatedAt: T0, revision: 3 },
        { key: "v2", scope: { kind: "global" }, value: true, expiresAt: "2000-01-01T00:00:00Z", updatedAt: T0, revision: 3 },
        { key: "v3", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: false, expiresAt: "2099-01-01T00:00:00Z", updatedAt: T0, revision: 3 },
      ] };
    };
    const load = async (v: unknown) => { fx.view = v; dropOwnerVariablesHost("h"); await loadOwnerVariables("h"); };
    const shownKeys = () => [...node.querySelectorAll<HTMLElement>("[data-owner-variable]")].map((r) => r.dataset.ownerVariable);
    const A = { kind: "agent", sessionId: "alden", projectId: "p1" } as const;

    it("values in effect first (this agent's own first, then by name: 报告详略, 变量0, 加跑检查 in pinyin); the rest fold into 「另有 N 个未生效」", async () => {
      useChineseCollation();
      await load(many());
      await draw(A);
      expect(shownKeys()).toEqual(["v3", "style", "v0", "extra_checks"]);
      const rest = node.querySelector<HTMLButtonElement>("[data-owner-variables-rest]")!;
      expect(rest.textContent).toBe("另有 4 个未生效");
      expect(rest.getAttribute("aria-expanded")).toBe("false");
      await act(async () => rest.click());
      expect(shownKeys()).toEqual(["v3", "style", "v0", "extra_checks", "v1", "v2", "v4", "v5"]);
      expect(node.querySelector<HTMLElement>("[data-owner-variable=v1]")!.dataset.ownerVariableStatus).toBe("cleared");
    });

    it("one line per variable: a short source tag only when inherited or set for this agent alone, the expiry only when it has one, the rest under ⋯ (one row open at a time)", async () => {
      await load(many());
      await draw(A);
      // Set for this agent alone: stands out, with 恢复继承 on the row.
      const own = row("v3");
      expect(own.querySelector<HTMLElement>("[data-owner-variable-source]")!.textContent).toBe("本智能体");
      expect(own.querySelector("[data-owner-variable-to-inherit]")).not.toBeNull();
      expect(own.querySelector("[data-owner-variable-expiry]")).not.toBeNull();
      // 长期 goes unsaid; nothing about levels or actions until ⋯.
      expect(row("v0").querySelector("[data-owner-variable-expiry]")).toBeNull();
      expect(row("v0").querySelector("[data-owner-variable-to-inherit]")).toBeNull();
      expect(node.querySelector("[data-owner-variable-details]")).toBeNull();
      expect(row("v0").querySelector<HTMLElement>("[data-owner-variable-name]")!.dataset.tip).toBe(["变量0", "v0", "继承自整台主机", "长期"].join("\n"));
      // The tag opens the row like ⋯ does; opening another closes it.
      await act(async () => row("v0").querySelector<HTMLButtonElement>("[data-owner-variable-source]")!.click());
      expect(row("v0").querySelector("[data-owner-variable-details]")).not.toBeNull();
      await act(async () => row("style").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
      expect(node.querySelectorAll("[data-owner-variable-details]")).toHaveLength(1);
      expect(row("style").querySelector("[data-owner-variable-details]")).not.toBeNull();
      // The project page: a value set there has no tag.
      await act(async () => root.unmount());
      root = createRoot(node);
      await draw({ kind: "project", projectId: "p1" });
      expect(row("style").querySelector("[data-owner-variable-source]")).toBeNull();
      expect(row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-source]")!.textContent).toBe("主机");
    });

    // Owner 2026-12-18 (direction A 「按来源分组」, docs/ui/popover-style.md): the popover groups the values in effect by
    // where they come from; a 单选 value is text opening a menu of its options, never a native select.
    it("the popover: values in effect under their source's heading; a 单选 value opens its options and writes where the row says", async () => {
      useChineseCollation();
      const v = many();
      v.values.push({ key: "style", scope: { kind: "agent", sessionId: "alden", projectId: "p1" }, value: "简短", expiresAt: null, updatedAt: T0, revision: 4 } as never);
      await load(v);
      let overlay: ReturnType<typeof useOverlayState> | null = null;
      const Probe = () => { overlay = useOverlayState(); return null; };
      await act(async () => root.render(h("div", null, h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never), h(Probe))));
      await flush();
      expect([...node.querySelectorAll<HTMLElement>("[data-owner-variables-group]")].map((g) => [g.dataset.ownerVariablesGroup, g.textContent])).toEqual([["agent", "Al只对 Alden2"], ["global", "整台主机2"]]);
      expect(shownKeys()).toEqual(["style", "v3", "v0", "extra_checks"]);
      expect(node.querySelector("select")).toBeNull();
      // This agent's own value says what it hides, with 恢复继承; the expiry only when there is one.
      expect(row("style").textContent).toContain("盖过项目 桌面的「详细」");
      expect(row("style").querySelector("[data-owner-variable-to-inherit]")).not.toBeNull();
      expect(row("style").querySelector("[data-owner-variable-expiry]")).toBeNull();
      expect(row("v3").querySelector("[data-owner-variable-expiry]")).not.toBeNull();
      const pick = row("style").querySelector<HTMLButtonElement>("[data-owner-variable-value]")!;
      expect(pick.textContent).toBe("简短");
      expect(pick.getAttribute("aria-label")).toBe("报告详略：在Alden（在桌面）改为");
      await act(async () => pick.click());
      const items = overlay!.menu!.items as { label: string; checked?: boolean; onSelect(): void }[];
      expect(items.map((i) => [i.label, !!i.checked])).toEqual([["简短", true], ["详细", false]]);
      await act(async () => items[1]!.onSelect());
      closeMenu();
      expect(fx.writes.filter((w) => w[0] === "write").at(-1)![1]).toMatchObject({ key: "style", scope: { kind: "agent", sessionId: "alden" }, action: "set", value: "详细" });
      // The open row: each level's own value, the one in use marked.
      const details = open("style").querySelector<HTMLElement>("[data-owner-variable-details]")!;
      expect(details.querySelector("[data-owner-variable-level-row=agent] [data-owner-variable-in-use]")).not.toBeNull();
      expect(details.querySelectorAll("[data-owner-variable-in-use]")).toHaveLength(1);
      consistent();
    });

    it("from 7 variables a filter in the header row, by name, key or purpose; the list keeps its height while filtering", async () => {
      useChineseCollation();
      await draw(A);
      expect(node.querySelector("[data-owner-variables-filter]")).toBeNull();
      await load(many());
      await draw(A);
      const input = node.querySelector<HTMLInputElement>("[data-owner-variables-head] [data-owner-variables-filter]")!;
      const type = (text: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); });
      await type("夜间");
      expect(shownKeys()).toEqual(["v3"]);
      expect(node.querySelector("[data-owner-variables-rest]")).toBeNull();
      await type("V1");
      expect(shownKeys()).toEqual(["v1"]);
      await type("没有这个");
      expect(shownKeys()).toEqual([]);
      expect(node.querySelector("[data-owner-variables-no-match]")!.textContent).toBe("没有匹配的变量");
      await type("");
      expect(shownKeys()).toEqual(["v3", "style", "v0", "extra_checks"]);
      expect(node.querySelector<HTMLElement>("[data-owner-variables-rows]")!.style.minHeight).toBe("");
    });

    // Review 2026-12-18 P1 (the kind of break the owner flagged on 12-17): a 改在 pick left behind in a row that closed.
    // What a row shows is where its control writes, on every path: open / close, another row, filter, fold, dialog.
    const consistent = () => {
      for (const r of node.querySelectorAll<HTMLElement>("[data-owner-variable]")) {
        const target = r.dataset.ownerVariableTarget;
        const writeAt = r.querySelector<HTMLElement>("[data-owner-variable-write-at]");
        if (writeAt) { expect(target, r.dataset.ownerVariable).toBe(writeAt.dataset.ownerVariableWriteAt); continue; }
        const tag = r.querySelector<HTMLElement>("[data-owner-variable-source]");
        if (tag) expect(target, r.dataset.ownerVariable).toBe(tag.dataset.ownerVariableSource);
        else if (r.dataset.ownerVariableOwn !== undefined) expect(target, r.dataset.ownerVariable).toBe(r.closest<HTMLElement>("[data-owner-variables-list]")!.dataset.ownerVariablesList);
      }
      // Review r2 P1: an editor starts at the value in effect at its level (inherited when that level has none), so changing only the expiry never changes the value.
      for (const e of document.querySelectorAll<HTMLElement>("[data-owner-variable-editor-for]")) {
        const v = e.querySelector<HTMLElement>("[data-owner-variable-editor-value]");
        const r = node.querySelector<HTMLElement>(`[data-owner-variable="${e.dataset.ownerVariableEditorFor}"]`);
        if (!v || !r || v.dataset.ownerVariableEditorValueDirty !== undefined || v.dataset.ownerVariableEditorScope !== r.dataset.ownerVariableTarget) continue;
        expect(v.dataset.ownerVariableEditorValue, `${e.dataset.ownerVariableEditorFor} editor`).toBe(r.dataset.ownerVariableTargetValue);
      }
    };
    const typeIn = (el: HTMLInputElement, text: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, text); el.dispatchEvent(new Event("input", { bubbles: true })); });

    it("P1: a 改在 pick ends when its row closes; the closed row's switch writes where its tag says (and the pick never comes back)", async () => {
      fx.apply = true;
      await load(many());
      await draw(A);
      consistent();
      // extra_checks comes from the whole host; pick 本智能体, then open another row without writing.
      await act(async () => level("extra_checks", "agent").click());
      expect(row("extra_checks").dataset.ownerVariableTarget).toBe("agent");
      consistent();
      await act(async () => row("style").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
      expect(row("extra_checks").querySelector("[data-owner-variable-details]")).toBeNull();
      expect(row("extra_checks").querySelector<HTMLElement>("[data-owner-variable-source]")!.textContent).toBe("主机");
      expect(row("extra_checks").dataset.ownerVariableTarget).toBe("global");
      consistent();
      // Its switch, straight from the closed row: the whole host's value, no value for this agent alone.
      await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
      expect(fx.writes.filter((w) => w[0] === "write").at(-1)![1]).toMatchObject({ key: "extra_checks", scope: { kind: "global" }, action: "set", value: false });
      expect((fx.view as ReturnType<typeof seed>).values.some((v) => v.key === "extra_checks" && v.scope.kind === "agent")).toBe(false);
      await draw(A);
      // Opened again: back at the source, the old pick gone.
      expect(open("extra_checks").querySelector<HTMLElement>("[data-owner-variable-write-at]")!.dataset.ownerVariableWriteAt).toBe("global");
      consistent();
      // Closing the same row with ⋯ ends the pick too.
      await act(async () => level("extra_checks", "agent").click());
      await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-more]")!.click());
      expect(row("extra_checks").dataset.ownerVariableTarget).toBe("global");
      consistent();
      // Filter (the row unmounts and comes back) and the fold: still where the tag says.
      await act(async () => level("extra_checks", "agent").click());
      const input = node.querySelector<HTMLInputElement>("[data-owner-variables-filter]")!;
      await typeIn(input, "v1");
      consistent();
      await typeIn(input, "");
      expect(row("extra_checks").dataset.ownerVariableTarget).toBe("global");
      consistent();
      await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variables-rest]")!.click());
      consistent();
    });

    it("P1 in the conversation: closing the dialog leaves the rows as they show; the dialog opens at the row's 改在 level", async () => {
      await load(many());
      await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
      await flush();
      // style is the project's 详细; 改在 整台主机, then 修改: the form starts at the whole host (review P3: it reset to the record in effect).
      await act(async () => level("style", "global").click());
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const checked = [...document.querySelectorAll<HTMLElement>("[data-owner-variable-dialog] [role=radio][aria-checked=true]")].map((b) => b.textContent);
      expect(checked).toContain("整台主机");
      consistent();
      await act(async () => document.querySelector<HTMLButtonElement>("[data-owner-variable-dialog] [data-owner-variable-cancel]")!.click());
      expect(document.querySelector("[data-owner-variable-dialog]")).toBeNull();
      consistent();
    });

    it("independent review keeps inherited false when only expiry changes", async () => {
      fx.apply = true;
      const v = many();
      v.values[0]!.value = false;
      await load(v);
      await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
      await flush();
      await act(async () => level("extra_checks", "project").click());
      expect(row("extra_checks").querySelector<HTMLElement>("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
      await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      consistent();
      const dialog = document.querySelector<HTMLElement>("[data-owner-variable-dialog]")!;
      expect(dialog.querySelector<HTMLElement>("[data-owner-variable-editor-value]")!.dataset.ownerVariableEditorValue).toBe("false");
      const today = [...dialog.querySelectorAll<HTMLElement>("[role=radio]")].find((b) => b.textContent === "今天结束")!;
      await act(async () => today.click());
      consistent();
      await act(async () => dialog.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
      await flush();
      expect(fx.writes.filter((w) => w[0] === "write").at(-1)![1]).toMatchObject({ key: "extra_checks", action: "set", scope: { kind: "project", projectId: "p1" }, value: false });
    });

    it("r2 P2: the agent list opens inside the dialog and the scope label follows the pick", async () => {
      await load(many());
      await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
      await flush();
      await act(async () => level("style", "agent").click());
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const dialog = document.querySelector<HTMLElement>("[data-owner-variable-dialog]")!;
      const radio = (text: string) => [...dialog.querySelectorAll<HTMLElement>("[role=radio]")].find((b) => b.textContent === text);
      expect(radio("本智能体")).toBeDefined();
      await act(async () => dialog.querySelector<HTMLButtonElement>("[data-testid=owner-variable-agent]")!.click());
      const list = document.querySelector<HTMLElement>("[role=listbox]")!;
      expect(list).not.toBeNull();
      expect(dialog.contains(list)).toBe(true);
      const other = [...list.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.getAttribute("aria-selected") !== "true")!;
      await act(async () => other.click());
      expect(radio("本智能体")).toBeUndefined();
      expect(radio("单个智能体")).toBeDefined();
    });

    it("r2 P2: while a save is on its way the fields are frozen, so nothing typed then is lost", async () => {
      await load(many());
      await draw({ kind: "project", projectId: "p1" });
      let release: () => void = () => {};
      fx.hold = new Promise<void>((r) => { release = r; });
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const editor = node.querySelector<HTMLElement>("[data-owner-variable-editor-for=style]")!;
      await typeIn(editor.querySelector<HTMLInputElement>("input")!, "保存中");
      expect(editor.querySelector<HTMLFieldSetElement>("[data-owner-variable-fields]")!.disabled).toBe(false);
      await act(async () => editor.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
      expect(editor.querySelector<HTMLFieldSetElement>("[data-owner-variable-fields]")!.disabled).toBe(true);
      fx.hold = undefined;
      await act(async () => release());
      await flush();
      expect(fx.writes.at(-1)![0]).toBe("edit");
    });

    it("P2: filtering away a row being edited keeps its draft; a second editor keeps the first one's", async () => {
      await load(many());
      await draw({ kind: "project", projectId: "p1" });
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const name = (key: string) => node.querySelector<HTMLInputElement>(`[data-owner-variable-editor-for="${key}"] input`)!;
      await typeIn(name("style"), "草稿保留 TEST");
      const input = node.querySelector<HTMLInputElement>("[data-owner-variables-filter]")!;
      input.focus();
      await typeIn(input, "v0");
      // Still there while filtered (its draft lives in it), and the filter keeps the focus.
      expect(name("style").value).toBe("草稿保留 TEST");
      expect(document.activeElement).toBe(input);
      await typeIn(input, "");
      expect(name("style").value).toBe("草稿保留 TEST");
      // Starting another edit keeps the first.
      await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      await typeIn(name("extra_checks"), "新草稿");
      expect(name("style").value).toBe("草稿保留 TEST");
      expect(name("extra_checks").value).toBe("新草稿");
    });

    it("P2: a save that finishes late closes only its own editor; Esc does nothing while saving", async () => {
      await draw({ kind: "project", projectId: "p1" });
      const name = (key: string) => node.querySelector<HTMLInputElement>(`[data-owner-variable-editor-for="${key}"] input`);
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      await typeIn(name("style")!, "报告写法");
      const late = deferred<unknown>();
      fx.fail.push({ method: "edit", result: late.promise });
      await act(async () => node.querySelector<HTMLButtonElement>(`[data-owner-variable-editor-for="style"] [data-owner-variable-save]`)!.click());
      // Meanwhile another editor with a draft.
      await act(async () => open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      await typeIn(name("extra_checks")!, "新草稿");
      const r6 = seed();
      r6.revision = 6;
      r6.definitions[1] = { ...r6.definitions[1]!, name: "报告写法" };
      late.resolve({ ok: true, value: r6 });
      await flush();
      await draw({ kind: "project", projectId: "p1" });
      expect(name("style")).toBeNull();
      expect(name("extra_checks")!.value).toBe("新草稿");
      expect(fx.writes.map((w) => w[0])).toEqual(["edit"]);
    });

    it("P2: the dialog ignores Esc while saving and while an input method composes; the filter keeps its text when Esc ends a composition", async () => {
      await load(many());
      await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
      await flush();
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const dialog = () => document.querySelector<HTMLElement>("[data-owner-variable-dialog]");
      const field = () => dialog()!.querySelector<HTMLInputElement>("input")!;
      const esc = (el: Element, composing: boolean) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, isComposing: composing })));
      await esc(field(), true);
      expect(dialog()).not.toBeNull();
      // The browser's own close request mid-composition: kept too.
      await act(async () => { field().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); dialog()!.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(dialog()).not.toBeNull();
      await act(async () => void field().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
      // Saving: Esc waits for it.
      const late = deferred<unknown>();
      fx.fail.push({ method: "edit", result: late.promise });
      await typeIn(field(), "报告写法");
      await act(async () => dialog()!.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
      await esc(field(), false);
      expect(dialog()).not.toBeNull();
      late.resolve({ ok: true, value: many() });
      await flush();
      expect(dialog()).toBeNull();
      // The filter: a composing Esc leaves the text; a plain one clears it.
      const input = node.querySelector<HTMLInputElement>("[data-owner-variables-filter]")!;
      await typeIn(input, "report");
      await esc(input, true);
      expect(input.value).toBe("report");
      await esc(input, false);
      expect(input.value).toBe("");
    });

    it("P3: the whole host's record is 移除设定 everywhere (levels, row end, its spoken name, 撤销)", async () => {
      await draw(A);
      const g = open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-level-inherit=global]")!;
      expect(g.textContent).toBe("移除设定");
      expect(g.getAttribute("aria-label")).toBe("加跑检查：移除整台主机的设定");
      await act(async () => g.click());
      expect(fx.undo.at(-1)!.text).toBe("已移除 加跑检查 在整台主机的设定");
      const end = open("extra_checks").querySelector<HTMLButtonElement>("[data-owner-variable-inherit=global]")!;
      expect(end.getAttribute("aria-label")).toBe("加跑检查：移除整台主机的设定");
    });

    it("P3: off for the agent, the groups say 未设置 rather than 未生效", async () => {
      await load({ ...many(), enabledProjectIds: [] });
      await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
      await flush();
      expect(node.querySelector("[data-owner-variables-rest]")!.textContent).toBe("另有 4 个未设置");
    });

    it("an open editor keeps its draft when its variable leaves the values in effect", async () => {
      await draw({ kind: "project", projectId: "p1" });
      await act(async () => open("style").querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click());
      const name = node.querySelector<HTMLInputElement>("[data-owner-variable-editor] input")!;
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "报告写法"); name.dispatchEvent(new Event("input", { bubbles: true })); });
      const v = seed();
      v.revision = 6;
      v.values[1] = { ...v.values[1]!, value: null as never, revision: 6 };
      await load(v);
      await draw({ kind: "project", projectId: "p1" });
      expect(node.querySelector<HTMLInputElement>("[data-owner-variable-editor] input")!.value).toBe("报告写法");
    });
  });

  it("a stale revision reads the store again and says so with its code", async () => {
    await draw({ kind: "global" });
    const reads = fx.reads;
    fx.writeResult = { ok: false, code: "owner_variable_revision_conflict", message: "Owner variables changed." };
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    await flush();
    expect(fx.reads).toBe(reads + 1);
    expect(fx.toasts[0]).toContain("已在其他地方修改");
    expect(fx.toasts[0]).toContain("owner_variable_revision_conflict");
    expect(fx.undo).toHaveLength(0);
  });

  it("offline: the switch is off and 新建 says why", async () => {
    fx.connected = false;
    await draw({ kind: "global" });
    expect(row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.disabled).toBe(true);
    expect(node.querySelector("[data-owner-variable-new]")!.getAttribute("data-disabled-reason")).toBe("主机未连接，暂时不能修改");
  });

  it("新建变量: save explains what is missing; then defines and sets, with notify", async () => {
    catalog = EN;
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-new]")!.click());
    const save = () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!;
    expect(save().getAttribute("data-disabled-reason")).toContain("Invalid key");
    const type = (label: string, value: string) => {
      const el = node.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => type("Key", "extra_checks"));
    expect(save().getAttribute("data-disabled-reason")).toBe("The key extra_checks already exists; choose another");
    await act(async () => type("Key", "release_ok"));
    await act(async () => type("Name", "Release today"));
    await act(async () => type("Purpose", "When Yes, a release may be filed the same day"));
    expect(save().getAttribute("data-disabled-reason")).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-editor] [role=switch][aria-label^=\"Notify\"]")!.click());
    await act(async () => save().click());
    await flush();
    expect(fx.writes.map((w) => w[0])).toEqual(["define", "write"]);
    expect(fx.writes[0]![1]).toEqual({ key: "release_ok", name: "Release today", description: "When Yes, a release may be filed the same day", type: "boolean", expectedRevision: 5 });
    expect(fx.writes[1]![1]).toEqual({ key: "release_ok", scope: { kind: "project", projectId: "p1" }, action: "set", value: true, expiresAt: null, notify: true, expectedRevision: 6 });
    expect(node.querySelector("[data-owner-variable-editor]")).toBeNull();
  });

  const typeInto = (label: string, value: string) => {
    const el = node.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const openEdit = async (key: string) => { await act(async () => open(key).querySelector<HTMLButtonElement>("[data-owner-variable-edit]")!.click()); };

  it("修改: name / purpose / options only, the saved value untouched; nothing changed says so", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    const save = () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!;
    expect(save().getAttribute("data-disabled-reason")).toBe("没有改动");
    expect(node.querySelector("[data-owner-variable-fixed]")!.textContent).toContain("单选");
    await act(async () => typeInto("名称", "报告写法"));
    await act(async () => typeInto("选项", "简短\n详细\n双语"));
    await act(async () => save().click());
    await flush();
    expect(fx.writes).toEqual([["edit", { key: "style", name: "报告写法", options: ["简短", "详细", "双语"], expectedRevision: 5 }]]);
  });

  it("removing an option a saved value uses: each place listed, cleared at its exact level (an agent's earlier project named)", async () => {
    const held = seed();
    held.values.push({ key: "style", scope: { kind: "agent", sessionId: "alden", projectId: "p0" } as never, value: "详细", expiresAt: null, updatedAt: T0, revision: 3 });
    fx.view = held;
    await loadOwnerVariables("h");
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("选项", "简短\n双语"));
    const earlier = { kind: "agent", sessionId: "alden", projectId: "p0" };
    fx.fail.push({ method: "edit", result: { ok: false, code: "owner_variable_option_in_use", message: "in use", details: { uses: [{ option: "详细", scope: { kind: "project", projectId: "p1" } }, { option: "详细", scope: earlier }], truncated: true } } });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    const list = node.querySelector<HTMLElement>("[data-owner-variable-in-use]")!;
    const uses = [...list.querySelectorAll<HTMLElement>("[data-owner-variable-use]")];
    expect(uses.map((u) => u.textContent!.split("清除")[0])).toEqual(["「详细」（项目 桌面）", "「详细」（Alden（曾在旧项目））"]);
    expect(list.textContent).toContain("只列出了部分位置");
    await act(async () => uses[1]!.querySelector<HTMLButtonElement>("[data-owner-variable-use-clear]")!.click());
    await flush();
    expect(fx.writes.at(-1)).toEqual(["write", { key: "style", scope: earlier, action: "clear", expectedRevision: 5 }]);
    expect(list.querySelectorAll("[data-owner-variable-use]")[1]!.textContent).toContain("已处理");
    expect(fx.undo.at(-1)!.text).toBe("已清除 报告详略 在Alden（曾在旧项目）的值");
    expect(node.querySelector("[data-owner-variable-editor]")).not.toBeNull();
  });

  it("删除变量: no confirmation; 撤销 restores with the deletion's revision", async () => {
    await draw({ kind: "global" });
    await openEdit("extra_checks");
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-delete]")!.click());
    await flush();
    expect(fx.writes[0]).toEqual(["delete", { key: "extra_checks", expectedRevision: 5 }]);
    expect(fx.undo[0]!.text).toBe("已删除 加跑检查");
    await act(async () => void (await fx.undo[0]!.undo()));
    expect(fx.writes[1]).toEqual(["restore", { key: "extra_checks", expectedRevision: 6, deletedRevision: 6 }]);
  });

  it("项目 › 设置: the project's switch writes the project's switch", async () => {
    await act(async () => root.render(h(OwnerVariablesProjectPart, { hostId: "h", projectId: "p1" } as never)));
    await flush();
    const sw = node.querySelector<HTMLButtonElement>("[role=switch][aria-label=对本项目开启]")!;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => sw.click());
    expect(fx.writes.find((w) => w[0] === "settings")![1]).toEqual({ expectedRevision: 5, enabled: false, projectId: "p1" });
  });

  it("the reminder: cutex's row in the interface language; an agent's copy stays a message; one not received sits by its time", async () => {
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    const now = Math.round(Date.now() / 1000);
    const external = (id: string, body: unknown) => ({ type: "functionCallOutput", id, name: "external_event", namespace: "external", output: JSON.stringify(body), externalInputView: null });
    const own = external("owner-variable-1", { source: { kind: "service", id: "cutex-owner-variables" }, type: "owner_variable_set", text: NOTICE });
    const copied = external("copied", { source: { kind: "agent", id: "mika" }, type: "message", text: NOTICE });
    const thread = timelineFromThreadRead({ thread: { id: "th", turns: [
      { id: "t1", status: "completed", startedAt: now - 600, completedAt: now - 590, items: [own, copied] },
      { id: "t2", status: "completed", startedAt: now - 60, completedAt: now - 30, items: [] },
    ] } } as never);
    await act(async () => root.render(h(TimelineBody, { timeline: thread, version: 1, sessionId: "alden", nameOf: (id: string) => id })));
    const tips = node.querySelectorAll("[data-system-tip=ownerVariable]");
    expect(tips).toHaveLength(1);
    expect(tips[0]!.querySelector("[data-testid=system-tip-summary]")!.textContent).toBe("主人变量 · extra_checks 已设置，智能体需要时读取当前值");
    // Received already (same id): not drawn again; the other one after t1 (set before t2 started).
    timelines.current = thread;
    fx.notices = [
      { id: "owner-variable-1", sessionId: "alden", key: "extra_checks", at: new Date((now - 300) * 1000).toISOString(), text: NOTICE },
      { id: "owner-variable-2", sessionId: "alden", key: "style", at: new Date((now - 300) * 1000).toISOString(), text: NOTICE.replace("extra_checks", "style") },
    ];
    await act(async () => root.render(h("div", null, h(OwnerVariableNoticesAttachment, { hostId: "h", sessionId: "alden", turnId: "t1", where: "inline", width: 600 }), h("hr"), h(OwnerVariableNoticesAttachment, { hostId: "h", sessionId: "alden", turnId: "t2", where: "inline", width: 600 }))));
    await flush();
    const placed = [...node.querySelectorAll<HTMLElement>("[data-owner-variable-notices-turn]")];
    expect(placed.map((p) => p.dataset.ownerVariableNoticesTurn)).toEqual(["t1"]);
    expect(placed[0]!.querySelectorAll("[data-owner-variable-notice]")).toHaveLength(1);
    expect(placed[0]!.textContent).toContain("style");
  });

  it("gating: a backend-shaped featureList opens all four entries to the owner; no capability or another user: none", () => {
    const featureList = ["asks", "queue-pause", "project-profile-scope-v1", "owner-variables"];
    const owner = hostFeatureSet({ featureList, user: null });
    const other = hostFeatureSet({ featureList, user: { id: "u-1", name: "Mia", isOwner: false, pending: false, grant: { projects: "all", standaloneAgents: [], send: true } } });
    const older = hostFeatureSet({ featureList: ["asks"], user: null });
    const entries = Object.values(ownerVariablesModule.contributes ?? {}).flat() as { requires?: { capabilities?: readonly string[] } }[];
    expect(entries).toHaveLength(4);
    const shown = (features: ReadonlySet<string>) => entries.filter((e) => (e.requires?.capabilities ?? []).every((c) => features.has(c))).length;
    expect([shown(owner), shown(other), shown(older)]).toEqual([4, 0, 0]);
  });

  it("修改 after a stale revision: the retry sends only the owner's field, another device's purpose stays", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("名称", "报告写法"));
    const theirs = seed();
    theirs.revision = 7;
    theirs.definitions[1] = { ...theirs.definitions[1]!, description: "别处改的用途" };
    fx.fail.push({ method: "edit", result: { ok: false, code: "owner_variable_revision_conflict", message: "changed" } });
    fx.view = theirs;
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    await draw({ kind: "project", projectId: "p1" });
    expect(node.querySelector<HTMLTextAreaElement>('[aria-label="用途说明"]')!.value).toBe("别处改的用途");
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    expect(fx.writes.at(-1)).toEqual(["edit", { key: "style", name: "报告写法", expectedRevision: 7 }]);
  });

  it("the same field changed on both sides: nothing is sent until the owner picks", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("名称", "我的名称"));
    const theirs = seed();
    theirs.revision = 6;
    theirs.definitions[1] = { ...theirs.definitions[1]!, name: "别处的名称" };
    fx.view = theirs;
    await act(async () => void (await loadOwnerVariables("h")));
    await draw({ kind: "project", projectId: "p1" });
    const save = () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!;
    expect(node.querySelector("[data-owner-variable-conflict]")).not.toBeNull();
    expect(save().getAttribute("data-disabled-reason")).toBe("请先处理与其他设备修改的冲突");
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-keep]")!.click());
    await act(async () => save().click());
    await flush();
    expect(fx.writes).toEqual([["edit", { key: "style", name: "我的名称", expectedRevision: 6 }]]);
  });

  it("撤销 after another device changed the same record: nothing is sent, and it says why", async () => {
    await draw({ kind: "global" });
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    const theirs = structuredClone(fx.view) as ReturnType<typeof seed>;
    theirs.revision = 9;
    theirs.values[0] = { ...theirs.values[0]!, revision: 9 } as never;
    fx.view = theirs;
    await act(async () => void (await loadOwnerVariables("h")));
    const writes = fx.writes.length;
    const err = await (fx.undo[0]!.undo() as Promise<unknown>).then(() => null, (e: Error) => e.message);
    expect(fx.writes).toHaveLength(writes);
    expect(err).toContain("owner_variable_changed_since");
  });

  it("a late reply with a lower revision is not taken back in", async () => {
    const late = deferred<unknown>();
    fx.readGate = late.promise;
    const reading = loadOwnerVariables("h");
    await setOwnerVariablesEnabledNow(true);
    expect(view().revision).toBe(6);
    late.resolve({ ok: true, value: seed() });
    await reading;
    expect(view().revision).toBe(6);
  });
  const setOwnerVariablesEnabledNow = (on: boolean) => store.setOwnerVariablesEnabled("h", on);

  it("host reset / capability gone / forbidden: the cached values go and replies from before are ignored", async () => {
    const late = deferred<unknown>();
    fx.readGate = late.promise;
    const reading = loadOwnerVariables("h");
    dropOwnerVariablesHost("h");
    late.resolve({ ok: true, value: seed() });
    expect((await reading) as { code?: string }).toMatchObject({ ok: false, code: "host_reset" });
    expect(useOwnerVariablesStore.getState().views.h).toBeUndefined();
    await loadOwnerVariables("h");
    expect(view().revision).toBe(5);
    hostFeatures(new Set());
    expect(useOwnerVariablesStore.getState().views.h).toBeUndefined();
    hostFeatures(new Set(["owner-variables"]));
    await loadOwnerVariables("h");
    fx.fail.push({ method: "read", result: { ok: false, code: "forbidden", message: "no" } });
    await loadOwnerVariables("h");
    expect(useOwnerVariablesStore.getState().views.h).toMatchObject({ status: "error", code: "forbidden" });
    expect(useOwnerVariablesStore.getState().views.h!.value).toBeUndefined();
  });

  it("undoing a deletion: a failed read after a stale revision answers that read's code, with no second restore", async () => {
    await draw({ kind: "global" });
    await openEdit("extra_checks");
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-delete]")!.click());
    await flush();
    fx.fail.push({ method: "restore", result: { ok: false, code: "owner_variable_revision_conflict", message: "changed" } });
    fx.fail.push({ method: "read", result: { ok: false, code: "unreachable", message: "down" } });
    const err = await (fx.undo[0]!.undo() as Promise<unknown>).then(() => null, (e: Error) => e.message);
    expect(fx.writes.filter((w) => w[0] === "restore")).toHaveLength(1);
    expect(err).toContain("unreachable");
  });

  it("the editor's value: saved with 撤销; a name saved but the value refused says so, and saving again sends only the value", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("名称", "报告写法"));
    const select = node.querySelector<HTMLSelectElement>("[data-owner-variable-value]")!;
    await act(async () => { select.value = "简短"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    fx.fail.push({ method: "write", result: { ok: false, code: "unreachable", message: "down" } });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    expect(node.querySelector("[data-owner-variable-error]")!.textContent).toContain("部分改动已保存");
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
    expect(fx.writes.map((w) => w[0])).toEqual(["edit", "write", "write"]);
    expect(fx.writes[2]![1]).toMatchObject({ key: "style", scope: { kind: "project", projectId: "p1" }, action: "set", value: "简短" });
    expect(fx.undo.at(-1)!.text).toBe("已把 报告写法 在项目 桌面设为简短");
    await act(async () => void (await fx.undo.at(-1)!.undo()));
    expect(fx.writes.at(-1)![1]).toMatchObject({ action: "set", value: "详细" });
  });

  it("keyboard: the editor's first field takes focus, closing returns it to the row; buttons name the variable", async () => {
    await draw({ kind: "global" });
    expect(open("extra_checks").querySelector("[data-owner-variable-edit]")!.getAttribute("aria-label")).toBe("修改 加跑检查");
    await openEdit("extra_checks");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("名称");
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-cancel]")!.click());
    expect(document.activeElement).toBe(open("extra_checks").querySelector("[data-owner-variable-edit]"));
  });

  it("the pinned panel switching agents starts a fresh list: an open editor never writes to the previous one", async () => {
    const gutter = (sessionId: string) => act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId, close: () => {} } as never)));
    await gutter("alden");
    await flush();
    await openEdit("extra_checks");
    // The conversation edits in a dialog over the list (UI audit 2026-12-17 D1), not in place of the row.
    expect(node.querySelector("[data-owner-variable-editor]")).toBeNull();
    expect(document.querySelector("[data-owner-variable-dialog][role=dialog] [data-owner-variable-editor=edit]")).not.toBeNull();
    expect(row("extra_checks")).not.toBeNull();
    // Esc closes the dialog only: marked handled, so the popover (GutterPopover: Esc with defaultPrevented) stays open.
    let seen: boolean | null = null;
    const onKey = (e: KeyboardEvent) => { seen = e.defaultPrevented; };
    window.addEventListener("keydown", onKey);
    await act(async () => document.querySelector("[data-owner-variable-dialog] input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    window.removeEventListener("keydown", onKey);
    expect(seen).not.toBe(false);
    expect(document.querySelector("[data-owner-variable-editor]")).toBeNull();
    await openEdit("extra_checks");
    await gutter("mika");
    expect(document.querySelector("[data-owner-variable-editor]")).toBeNull();
  });

  it("a reminder cue during the first read is kept; a failed read shows once in the panel with 重试", async () => {
    const first = deferred<unknown>();
    fx.noticesGate = first.promise;
    const reading = store.loadNotices("h", "alden");
    const cue = { id: "owner-variable-9", sessionId: "alden", key: "style", at: new Date().toISOString(), text: NOTICE };
    fx.hostEvent!({ hostId: "h", envelope: { cutex: { method: "cutex/ownerVariable/notice", params: cue } } });
    first.resolve({ ok: true, value: { items: [], nextBefore: null } });
    await reading;
    expect(useOwnerVariablesStore.getState().notices["h\nalden"]!.value!.map((n) => n.id)).toEqual(["owner-variable-9"]);
    dropOwnerVariablesHost("h");
    fx.noticesGate = Promise.resolve({ ok: false, code: "unreachable", message: "down" });
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
    await flush();
    expect(node.querySelectorAll("[data-owner-variables-notices-error=unreachable]")).toHaveLength(1);
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variables-notices-retry]")!.click());
    await flush();
    expect(node.querySelector("[data-owner-variables-notices-error]")).toBeNull();
  });

  // ── incremental review eaaa6ee0 ──
  const refuseOption = async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("选项", "简短\n双语"));
    fx.fail.push({ method: "edit", result: { ok: false, code: "owner_variable_option_in_use", message: "in use", details: { uses: [{ option: "详细", scope: { kind: "project", projectId: "p1" } }], truncated: false } } });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    await flush();
  };
  /** Another device sets the project's style to 简短 (r6). */
  const theyPickShort = () => {
    const v = seed();
    v.revision = 6;
    v.values[1] = { ...v.values[1]!, value: "简短", revision: 6 } as never;
    fx.view = v;
  };

  it("P1 option in use, via a stale revision: clearing never clears the value another device picked meanwhile", async () => {
    await refuseOption();
    theyPickShort();
    fx.fail.push({ method: "write", result: { ok: false, code: "owner_variable_revision_conflict", message: "changed" } });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-use-clear]")!.click());
    await flush();
    await draw({ kind: "project", projectId: "p1" });
    // One clear went out with r5 (refused); after the read the level holds 简短: nothing more is sent.
    expect(fx.writes.filter((w) => w[0] === "write")).toHaveLength(1);
    expect(node.querySelector("[data-owner-variable-use-clear]")).toBeNull();
    expect(node.querySelector("[data-owner-variable-use-moved]")!.textContent).toBe("已在其他地方更改，请重新保存选项");
  });

  it("P1 option in use, after a refresh: the row offers no action over the new value", async () => {
    await refuseOption();
    theyPickShort();
    await act(async () => void (await loadOwnerVariables("h")));
    await draw({ kind: "project", projectId: "p1" });
    expect(node.querySelector("[data-owner-variable-use-inherit]")).toBeNull();
    expect(node.querySelector("[data-owner-variable-use-moved]")).not.toBeNull();
    expect(fx.writes.filter((w) => w[0] === "write")).toHaveLength(0);
  });

  it("P1 name and value saved together: a change to the value elsewhere while the name is out stops the value step", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    await act(async () => typeInto("名称", "报告写法"));
    const select = node.querySelector<HTMLSelectElement>("[data-owner-variable-value]")!;
    await act(async () => { select.value = "简短"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    const named = deferred<unknown>();
    fx.fail.push({ method: "edit", result: named.promise });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-save]")!.click());
    // Meanwhile: the rename lands as r6 (its reply is late), another device clears the project's value (r7), read first.
    const r6 = seed();
    r6.revision = 6;
    r6.definitions[1] = { ...r6.definitions[1]!, name: "报告写法" };
    const r7 = { ...r6, revision: 7, values: [r6.values[0]!] };
    fx.view = r7;
    await act(async () => void (await loadOwnerVariables("h")));
    await draw({ kind: "project", projectId: "p1" });
    named.resolve({ ok: true, value: r6 });
    await flush();
    await draw({ kind: "project", projectId: "p1" });
    expect(fx.writes.map((w) => w[0])).toEqual(["edit"]);
    expect(view().revision).toBe(7);
    expect(node.querySelector("[data-owner-variable-error]")!.textContent).toContain("值未保存");
    expect(node.querySelector("[data-owner-variable-conflict=value]")).not.toBeNull();
  });

  it("用最新值 takes the latest as it is: a cleared value chooses none, a timed one keeps its expiry; the local change is dropped", async () => {
    await draw({ kind: "project", projectId: "p1" });
    await openEdit("style");
    const select = () => node.querySelector<HTMLSelectElement>("[data-owner-variable-value]")!;
    await act(async () => { select().value = "简短"; select().dispatchEvent(new Event("change", { bubbles: true })); });
    const v = seed();
    v.revision = 6;
    v.values[1] = { ...v.values[1]!, value: null as never, expiresAt: "2032-01-12T13:00:00.000Z" as never, revision: 6 };
    fx.view = v;
    await act(async () => void (await loadOwnerVariables("h")));
    await draw({ kind: "project", projectId: "p1" });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-owner-variable-take]")!.click());
    expect(select().value).toBe("");
    expect(node.querySelector<HTMLInputElement>("[data-owner-variable-expiry]")!.value.startsWith("2032-01-1")).toBe(true);
    expect(node.querySelector("[data-owner-variable-save]")!.getAttribute("data-disabled-reason")).toBe("没有改动");
  });

  it("a refusal (read, write or reminders): values and reminders go, and a reply sent before never brings them back", async () => {
    await store.loadNotices("h", "alden");
    const early = deferred<unknown>();
    fx.readGate = early.promise;
    const first = loadOwnerVariables("h");
    fx.fail.push({ method: "read", result: { ok: false, code: "forbidden", message: "no" } });
    await loadOwnerVariables("h");
    early.resolve({ ok: true, value: seed() });
    await first;
    expect(useOwnerVariablesStore.getState().views.h).toEqual({ status: "error", code: "forbidden", message: "no" });
    expect(useOwnerVariablesStore.getState().notices["h\nalden"]).toBeUndefined();
    await loadOwnerVariables("h");
    expect(view().revision).toBe(5);
    fx.fail.push({ method: "write", result: { ok: false, code: "forbidden", message: "no" } });
    await store.writeOwnerVariable("h", { key: "extra_checks", scope: { kind: "global" }, action: "inherit" });
    expect(useOwnerVariablesStore.getState().views.h).toEqual({ status: "error", code: "forbidden", message: "no" });
  });

  it("an undo made on one connection does nothing on the next, even when the same record revision is read there", async () => {
    await draw({ kind: "global" });
    await act(async () => row("extra_checks").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    const writes = fx.writes.length;
    const err = await (fx.undo[0]!.undo() as Promise<unknown>).then(() => null, (e: Error) => e.message);
    expect(fx.writes).toHaveLength(writes);
    expect(err).toContain("host_reset");
  });
});

// The quick bar's 变量 (owner 2026-12-17): values in effect at a glance (the button's number, the icon-only bar's mark
// and its key = value list on hover); none when the switch is off for the agent (it reads none); the panel offers the
// switch right there when it is off.
const { OwnerVariablesTrigger, useOwnerVariablesBadge } = await import("../src/renderer/src/modules/owner-variables/Views");
describe("主人变量 in the quick bar", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.view = seed(); fx.writes = []; fx.undo = []; fx.toasts = []; fx.fail = []; fx.writeResult = null; fx.connected = true;
    catalog = ZH;
    hostFeatures(new Set(["owner-variables"]));
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const trigger = async (sessionId: string) => {
    await act(async () => root.render(h(OwnerVariablesTrigger, { hostId: "h", sessionId, open: false, toggle: () => {}, where: "gutter" })));
    return node.querySelector<HTMLElement>("[data-owner-variables-trigger]")!;
  };
  const badge = async (sessionId: string) => {
    let out: ReturnType<typeof useOwnerVariablesBadge> | undefined;
    const Probe = () => { out = useOwnerVariablesBadge("h", sessionId); return null; };
    await act(async () => root.render(h(Probe)));
    return out;
  };

  it("on for the agent's project: the number in effect, and each key = value on hover (button and icon-only mark)", async () => {
    useChineseCollation();
    const el = await trigger("alden");
    expect(el.dataset.ownerVariablesInEffect).toBe("2");
    expect(el.textContent).toContain("2");
    // By name, like the panel: 报告详略 before 加跑检查.
    const tip = "主人变量 · 对本智能体生效 2 项\nstyle = 详细\nextra_checks = 是";
    expect(el.dataset.tip).toBe(tip);
    expect(await badge("alden")).toEqual({ text: "2", tip });
  });

  it("off for the agent (no project, the whole host off): no number, the button as before, no mark", async () => {
    const el = await trigger("mika");
    expect(el.dataset.ownerVariablesInEffect).toBeUndefined();
    expect(el.textContent).toBe("变量");
    expect(el.dataset.tip).toBe("主人变量");
    expect(await badge("mika")).toBeNull();
  });

  it("the panel offers the switch while off: the project's when the agent has one, else the whole host's; none when on", async () => {
    fx.view = { ...seed(), enabledProjectIds: [] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
    const sw = node.querySelector<HTMLElement>("[data-owner-variables-panel-switch]")!;
    expect(sw.dataset.ownerVariablesPanelSwitch).toBe("project");
    expect(sw.textContent).toContain("对本项目开启");
    await act(async () => sw.querySelector<HTMLButtonElement>("[role=switch]")!.click());
    expect(fx.writes.find((w) => w[0] === "settings")![1]).toEqual({ expectedRevision: 5, enabled: true, projectId: "p1" });
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "mika", close: () => {} } as never)));
    expect(node.querySelector<HTMLElement>("[data-owner-variables-panel-switch]")!.dataset.ownerVariablesPanelSwitch).toBe("host");
    fx.view = seed();
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
    expect(node.querySelector("[data-owner-variables-panel-switch]")).toBeNull();
  });

  it("offline: the panel's switch is disabled and says why on hover", async () => {
    fx.view = { ...seed(), enabledProjectIds: [] };
    dropOwnerVariablesHost("h");
    await loadOwnerVariables("h");
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
    fx.connected = false;
    await act(async () => root.render(h(OwnerVariablesGutter, { hostId: "h", sessionId: "alden", close: () => {} } as never)));
    const wrap = node.querySelector<HTMLElement>("[data-owner-variables-panel-switch] [data-tip]");
    expect(wrap?.dataset.tip).toBe("主机未连接，暂时不能修改");
    expect(wrap?.querySelector<HTMLButtonElement>("[role=switch]")?.disabled).toBe(true);
  });
});
