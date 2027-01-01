// @vitest-environment jsdom
// 工作中提示 (owner 2026-12-15; `timeline.workingIndicator`, contracts 1.38–1.39, docs/desktop-modules.md §35):
// - the host: no item = the core's dots and words unchanged; an item gets the core's words, the specific status (none for
//   工作中) and a step mark while the turn works; a wait for the owner keeps the core's;
// - the module: lines (empty = presets, one ellipsis at most), 流光 by default, one line per turn or the next at each step
//   (at most every 1.5 s), the status after or before, 工作中 alone hidden unless asked for, the old 轮换 migrated, nothing
//   moving with reduced motion; the settings page writes this device's prefs.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ items: [] as unknown[], prefs: new Map<string, unknown>(), listeners: new Set<() => void>(), reduce: false }));
const api = vi.hoisted(() => new Proxy({}, { get: (_target, key) => key === "then" ? undefined : () => Promise.resolve(null) }));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await importOriginal<object>()),
    useModulePref: (_m: string, key: string, fallback: unknown) => {
      const value = useSyncExternalStore((fn: () => void) => (fx.listeners.add(fn), () => void fx.listeners.delete(fn)), () => (fx.prefs.has(key) ? fx.prefs.get(key) : fallback));
      return [value, (next: unknown) => { fx.prefs.set(key, next); fx.listeners.forEach((fn) => fn()); }];
    },
  };
});

// The outlet reads the slot from a started host only (none: the core's look).
vi.mock("../src/renderer/src/modules/app", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startedAppModules: () => (fx.items.length ? { snapshot: (slot: string) => (slot === "timeline.workingIndicator" ? fx.items : []), subscribe: () => () => {} } : null),
}));

const { TurnTail } = await import("../src/renderer/src/components/Timeline");
const { TimelineViewContext } = await import("../src/renderer/src/modules/timelineItemsView");
const { CODEX_FEATURES } = await import("../src/renderer/src/lib/agentFeatures");
const { timelineFromThreadRead } = await import("../src/renderer/src/lib/timeline");
const { ModuleWorkingIndicator, WorkingIndicatorView } = await import("../src/renderer/src/modules/working-indicator/Indicator");
const { WorkingIndicatorSettingsPage } = await import("../src/renderer/src/modules/working-indicator/Settings");
const model = await import("../src/renderer/src/modules/working-indicator/model");
const workingIndicatorModule = (await import("../src/renderer/src/modules/working-indicator")).default;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const context = { sessionId: "busy", hostId: "local", agent: CODEX_FEATURES, tools: [], received: [] };
const turnWith = (items: unknown[]) => timelineFromThreadRead({ thread: { id: "th", turns: [{ id: "busy", status: "inProgress", items }] } } as never);
const tail = (timeline: ReturnType<typeof turnWith>) => renderToStaticMarkup(h(TimelineViewContext.Provider, { value: context as never }, h(TurnTail, { sessionId: "busy", timeline })));
const probe = { moduleId: "working-indicator", mode: "show", item: { id: "probe.line", Indicator: ({ phrase, detail, step }: { phrase: string; detail?: string | null; step?: string }) => h("span", { "data-probe": phrase, "data-detail": detail ?? "(none)", "data-step": step }, `custom:${phrase}`) } };

beforeEach(() => {
  fx.items = [];
  fx.prefs.clear();
  fx.reduce = false;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") && fx.reduce, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());


describe("the timeline's working line (host)", () => {
  it("refreshes the live reasoning preview without a parent render", async () => {
    const { createStreamRenderSource, StreamRenderContext } = await import("../src/renderer/src/lib/streamRender");
    const timeline = turnWith([]);
    const think = { kind: "reasoning" as const, id: "think", turnId: "busy", summary: [], content: ["first preview"], streaming: true, startedAt: 1, completedAt: null };
    timeline.activeTurnId = "busy";
    timeline.turns[0]!.entryIds.push(think.id);
    timeline.entries.set(think.id, think);
    let view = { timeline, version: 1, textVersion: 0 };
    let notify = () => {};
    const source = createStreamRenderSource(() => view as never, (listener) => { notify = listener; return () => {}; });
    const node = document.createElement("div"), root = createRoot(node);
    try {
      await act(async () => root.render(h(StreamRenderContext.Provider, { value: { source, sessionId: "busy" } },
        h(TimelineViewContext.Provider, { value: context as never }, h(TurnTail, { sessionId: "busy", timeline })))));
      expect(node.textContent).toContain("first preview");
      timeline.entries.set(think.id, { ...think, content: ["second preview"] });
      view = { timeline, version: 2, textVersion: 1 };
      await act(async () => notify());
      expect(node.textContent).toContain("second preview");
    } finally { await act(async () => root.unmount()); }
  });

  it("no item: the core's busy dots and words, unchanged", () => {
    const html = tail(turnWith([{ id: "tool", type: "commandExecution", command: "test", status: "inProgress" }]));
    expect(html).toContain("animate-bounce");
    expect(html).toContain("turn.activity.command");
    expect(html).not.toContain("data-probe");
  });

  it("an item gets the core's words, the specific status (none for 工作中) and a step mark; a wait for the owner keeps the core's", () => {
    fx.items = [probe];
    const html = tail(turnWith([{ id: "tool", type: "commandExecution", command: "test", status: "inProgress" }]));
    expect(html).toContain('data-probe="turn.activity.command"');
    expect(html).toContain('data-detail="turn.activity.command"');
    expect(html).toContain('data-step="tool|command"');
    expect(html).not.toContain("animate-bounce");
    const generic = tail(turnWith([]));
    expect(generic).toContain('data-probe="turn.activity.working"');
    expect(generic).toContain('data-detail="(none)"');
    // Waiting for the owner's approval: the core's words in the warning colour, no item.
    const waiting = turnWith([{ id: "tool", type: "commandExecution", command: "rm", status: "inProgress" }]);
    waiting.pending.set("r1", { id: 1, method: "item/commandExecution/requestApproval", params: {} });
    const html2 = tail(waiting);
    expect(html2).toContain("turn.activity.approval");
    expect(html2).not.toContain("data-probe");
  });

  it("the module contributes the slot item and its page under 模块, off by default", () => {
    expect(workingIndicatorModule.defaultEnabled).toBe(false);
    expect(workingIndicatorModule.contributes?.["timeline.workingIndicator"]?.[0]?.id).toBe("working-indicator.line");
    expect(workingIndicatorModule.contributes?.["settings.page"]?.[0]).toMatchObject({ page: "working-indicator", navParent: "modules", source: "local" });
  });
});

describe("the module's settings and lines", () => {
  it("lines: trimmed, empty ones left out, capped; one ellipsis at most (末尾点点 draws its own)", () => {
    expect(model.parseLines("  A  \n\n B\r\n" + "x".repeat(60))).toEqual(["A", "B", "x".repeat(model.MAX_LINE_LENGTH)]);
    expect(model.parseLines(Array.from({ length: 80 }, (_, i) => `l${i}`).join("\n"))).toHaveLength(model.MAX_LINES);
    expect(["正在搅拌星辉......", "少女祈祷中…", "读取中。。。", "Loading...", "Plain"].map((x) => model.displayLine(x, "dots"))).toEqual(["正在搅拌星辉", "少女祈祷中", "读取中", "Loading", "Plain"]);
    for (const style of ["shimmer", "blink", "spinner"] as const) {
      expect(["正在搅拌星辉......", "少女祈祷中…", "读取中。。。", "Plain"].map((x) => model.displayLine(x, style))).toEqual(["正在搅拌星辉…", "少女祈祷中…", "读取中…", "Plain"]);
    }
    expect(model.displayLine("…", "dots")).toBe("…");
  });

  it("defaults: 流光, one line per turn, status after, 工作中 hidden; a saved 轮换 reads as 每步换一条 · 顺序", () => {
    const raw = { lines: undefined, change: null, order: undefined, style: undefined, subtitle: undefined, position: undefined, showGeneric: undefined };
    expect(model.readSettings(raw)).toEqual(model.DEFAULT_SETTINGS);
    expect(model.DEFAULT_SETTINGS).toMatchObject({ style: "shimmer", change: "turn", position: "after", showGeneric: false, subtitle: true });
    expect(model.readSettings({ ...raw, order: "cycle" })).toMatchObject({ change: "step", order: "sequential" });
    expect(model.readSettings({ ...raw, order: "random" })).toMatchObject({ change: "turn", order: "random" });
    expect(model.readSettings({ ...raw, order: "cycle", change: "turn" })).toMatchObject({ change: "turn", order: "sequential" });
    expect(model.readSettings({ ...raw, style: "dots", position: "bogus" })).toMatchObject({ style: "dots", position: "after" });
  });

  it("the status: the specific one; 工作中 only when asked for; none with 保留当前状态 off", () => {
    const s = model.DEFAULT_SETTINGS;
    expect(model.statusText(s, "工作中", "运行命令")).toBe("运行命令");
    expect(model.statusText(s, "工作中", null)).toBeNull();
    expect(model.statusText({ ...s, showGeneric: true }, "工作中", null)).toBe("工作中");
    expect(model.statusText({ ...s, subtitle: false }, "工作中", "运行命令")).toBeNull();
    expect(model.statusText(s, "运行命令", undefined)).toBe("运行命令");
  });

  it("next lines: in order carries on; at random never repeats the one shown", () => {
    expect(model.nextIndex("sequential", 2, 3)).toBe(0);
    expect(model.firstIndex("sequential", 3)).toBe(1);
    expect(model.nextIndex("random", 1, 3, () => 0.99)).toBe(2);
    expect(model.nextIndex("random", 1, 3, () => 0.5)).toBe(2);
    expect(model.nextIndex("random", 1, 3, () => 0)).toBe(0);
    expect(model.nextIndex("random", 0, 1)).toBe(0);
  });
});

describe("the module's look", () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    vi.useRealTimers();
  });
  const render = (el: ReturnType<typeof h>) => act(async () => root.render(el));
  const advance = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
  const settings = (patch: Partial<typeof model.DEFAULT_SETTINGS>) => ({ ...model.DEFAULT_SETTINGS, ...patch });
  const text = () => node.querySelector("[data-working-text]")!.textContent;
  const view = (props: { detail?: string | null; step?: string; phrase?: string }, patch: Partial<typeof model.DEFAULT_SETTINGS>, key = "v") =>
    h(WorkingIndicatorView, { key, phrase: props.phrase ?? "工作中", detail: props.detail, step: props.step, settings: settings(patch) });

  it("流光 is the default: a band sweeps the line only (styles.css .text-shimmer), not the status; reduced motion: plain text", async () => {
    fx.prefs.set("lines", "星尘编织中…");
    await render(h(ModuleWorkingIndicator, { phrase: "工作中", detail: "运行命令", step: "a", hostId: "local", sessionId: "s" }));
    expect(node.querySelector("[data-working-text]")!.classList.contains("text-shimmer")).toBe(true);
    expect(text()).toBe("星尘编织中…");
    expect(node.querySelector("[data-working-phrase]")!.classList.contains("text-shimmer")).toBe(false);
    expect(node.querySelector("[data-working-phrase]")!.textContent).toBe("运行命令");
    fx.reduce = true;
    await render(view({ detail: "运行命令" }, { lines: "星尘编织中…" }, "still"));
    expect(node.querySelector(".text-shimmer")).toBeNull();
  });

  it("工作中 alone is hidden by default and shown when asked for; the status goes after or before the line", async () => {
    await render(view({ detail: null }, { lines: "星尘编织中…" }));
    expect(node.querySelector("[data-working-phrase]")).toBeNull();
    expect(node.textContent).not.toContain("·");
    await render(view({ detail: null }, { lines: "星尘编织中…", showGeneric: true }, "g"));
    expect(node.querySelector("[data-working-phrase]")!.textContent).toBe("工作中");
    await render(view({ detail: "运行命令" }, { lines: "星尘编织中…", position: "before" }, "b"));
    const parts = [...node.querySelector("[data-working-indicator]")!.children].map((el) => el.textContent);
    expect(parts).toEqual(["运行命令", "·", "星尘编织中…"]);
    await render(view({ detail: "运行命令" }, { lines: "星尘编织中…", position: "after" }, "a"));
    expect([...node.querySelector("[data-working-indicator]")!.children].map((el) => el.textContent)).toEqual(["星尘编织中…", "·", "运行命令"]);
  });

  it("每个回合一条: steps change nothing; 每步换一条 · 顺序: the next line at a step, at most every 1.5 s, quick steps share one change", async () => {
    const lines = "一\n二\n三\n四";
    await render(view({ step: "s0" }, { lines, change: "turn" }));
    const once = text();
    await render(view({ step: "s1" }, { lines, change: "turn" }));
    await advance(5000);
    expect(text()).toBe(once);
    await render(view({ step: "s0" }, { lines, change: "step", order: "sequential" }, "step"));
    const first = text()!;
    const order = ["一", "二", "三", "四"];
    const after = (from: string, n: number) => order[(order.indexOf(from) + n) % 4];
    await render(view({ step: "s1" }, { lines, change: "step", order: "sequential" }, "step"));
    await advance(1000);
    expect(text()).toBe(first); // not before 1.5 s since the turn's line showed
    await render(view({ step: "s2" }, { lines, change: "step", order: "sequential" }, "step"));
    await render(view({ step: "s3" }, { lines, change: "step", order: "sequential" }, "step"));
    await advance(600);
    expect(text()).toBe(after(first, 1)); // three quick steps: one change
    await render(view({ step: "s4" }, { lines, change: "step", order: "sequential" }, "step"));
    // The gap counts from the last change (at 1.5 s): this step changes the line at 3 s.
    await advance(1299);
    expect(text()).toBe(after(first, 1));
    await advance(101);
    expect(text()).toBe(after(first, 2));
  });

  it("styles: dots fill in turn, the spinner turns, the letters wave; reduced motion: nothing moves", async () => {
    await render(view({}, { lines: "祈祷中…", style: "dots" }));
    expect(node.querySelector("[data-working-text] .truncate")!.textContent).toBe("祈祷中");
    const visible = () => node.querySelectorAll("[data-working-text] [aria-hidden] span:not(.invisible)").length;
    const v1 = visible();
    await advance(400);
    expect(visible()).toBe((v1 + 1) % 4);
    await render(view({}, { lines: "祈祷中", style: "spinner" }, "sp"));
    const glyph = () => node.querySelector("[data-working-spinner]")!.textContent;
    const g1 = glyph();
    await advance(90);
    expect(glyph()).not.toBe(g1);
    await render(view({}, { lines: "祈祷中", style: "blink" }, "bl"));
    expect(node.querySelectorAll(".animate-pulse")).toHaveLength(3);
    fx.reduce = true;
    await render(view({}, { lines: "祈祷中", style: "spinner" }, "sp2"));
    expect(glyph()).toBe(model.SPINNER_STILL);
    await render(view({}, { lines: "祈祷中", style: "blink" }, "bl2"));
    expect(node.querySelectorAll(".animate-pulse")).toHaveLength(0);
    await render(view({}, { lines: "祈祷中", style: "dots" }, "d2"));
    expect(node.querySelectorAll("[data-working-text] [aria-hidden] .invisible")).toHaveLength(0);
  });

  it("the settings page: 流光 first; order only for 每步换一条; position and 工作中 under 保留当前状态; 加入内置预设 appends; the preview follows", async () => {
    fx.prefs.set("style", "dots");
    await render(h(WorkingIndicatorSettingsPage));
    const radios = (prefix: string) => [...node.querySelectorAll<HTMLButtonElement>("[role=radio]")].filter((r) => r.textContent!.startsWith(prefix));
    expect(radios("working-indicator.style.").map((r) => r.textContent)).toEqual(["working-indicator.style.shimmer", "working-indicator.style.dots", "working-indicator.style.blink", "working-indicator.style.spinner"]);
    expect(radios("working-indicator.style.dots")[0]!.getAttribute("aria-checked")).toBe("true"); // a saved style keeps its choice
    expect(radios("working-indicator.order.")).toHaveLength(0);
    await act(async () => radios("working-indicator.change.step")[0]!.click());
    expect(fx.prefs.get("change")).toBe("step");
    await act(async () => radios("working-indicator.order.sequential")[0]!.click());
    expect([fx.prefs.get("change"), fx.prefs.get("order")]).toEqual(["step", "sequential"]);
    await act(async () => radios("working-indicator.position.before")[0]!.click());
    expect(fx.prefs.get("position")).toBe("before");
    expect(node.textContent).toContain("working-indicator.showGeneric");
    await act(async () => radios("working-indicator.style.shimmer")[0]!.click());
    expect(fx.prefs.get("style")).toBe("shimmer");
    expect(node.querySelector("[data-working-preview] .text-shimmer")).not.toBeNull();
    expect(node.querySelector("[data-working-preview] [data-status-position]")!.getAttribute("data-status-position")).toBe("before");
    await act(async () => fx.listeners.forEach((fn) => fn()));
    fx.prefs.set("lines", "我的提示\nworking-indicator.preset.gears");
    await act(async () => fx.listeners.forEach((fn) => fn()));
    await act(async () => node.querySelector<HTMLButtonElement>("[data-working-add-presets]")!.click());
    const lines = String(fx.prefs.get("lines")).split("\n");
    expect(lines[0]).toBe("我的提示");
    expect(lines).toHaveLength(1 + model.PRESET_KEYS.length);
    // 保留当前状态 off: no position or 工作中 rows.
    fx.prefs.set("subtitle", false);
    await act(async () => fx.listeners.forEach((fn) => fn()));
    expect(radios("working-indicator.position.")).toHaveLength(0);
  });

  it("the shimmer rule: muted text with the foreground as the band, left to right, 1.5–2.5 s, none with reduced motion", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(__dirname, "../src/renderer/src/styles.css"), "utf8");
    const start = css.indexOf(".text-shimmer {");
    const rule = css.slice(start, css.indexOf("}", start));
    expect(rule).toContain("linear-gradient(90deg, var(--fg-muted) 0%, var(--fg-muted) 40%, var(--fg) 50%");
    expect(rule).toContain("background-clip: text");
    const secs = Number(rule.match(/animation: text-shimmer ([0-9.]+)s/)?.[1]);
    expect(secs).toBeGreaterThanOrEqual(1.5);
    expect(secs).toBeLessThanOrEqual(2.5);
    const frames = css.slice(css.indexOf("@keyframes text-shimmer"), css.indexOf("@keyframes text-shimmer") + 120);
    expect(frames.indexOf("100% 0")).toBeLessThan(frames.indexOf("to"));
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  .text-shimmer"));
    expect(reduced.slice(0, 200)).toContain("animation: none");
  });
});
