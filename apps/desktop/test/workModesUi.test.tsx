// @vitest-environment jsdom
// 项目 › 构筑 (G1, owner-approved design §2–5), renderer side, against the module's own preview host (mock.ts):
// - no capability: nothing is asked and nothing shows; a failed read says 状态未知 with the raw code, never 已关闭;
// - the head: phase, the loadout in use, counts the host does not know as 「—」; another host's record is read-only and
//   切换 says why; a blocked host says so with its reason;
// - a switch waits for a second click with its effect (unknown numbers as 「—」), then offers 撤销 (back to before);
// - 规则 lists the version in use in the host's four-layer order; 历史 names each receipt and opens a save's differences;
// - an empty project offers 新建 with the desktop templates.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  api: null as unknown,
  features: new Set<string>(["work-modes-v1"]),
  calls: [] as string[],
  undo: [] as { text: string; undo: () => unknown }[],
  notices: [] as string[],
  enabled: true,
  catalog: {} as Record<string, string>,
}));
const fill = (text: string, vars?: Record<string, unknown>) =>
  text
    .replace(/{{owner}}/g, "主人").replace(/{{director}}/g, "主管").replace(/{{agent}}/g, "智能体")
    .replace(/\{(\w+)\}/g, (all, name: string) => (vars && name in vars ? String(vars[name]) : all));

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  bridge: { on: () => () => {} },
}));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) => {
      fx.calls.push(name);
      return (fx.api as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
    },
  }),
}));
vi.mock("../src/renderer/src/store", async (original) => ({ ...(await original<object>()), featuresOf: () => fx.features }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars), locale: "zh-CN" }),
  translate: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars),
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: (text: string, undo: () => unknown) => fx.undo.push({ text, undo }), deferWithUndo: () => {} }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (text: string) => void fx.notices.push(text) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => fx.enabled, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {}, openPage: () => {} } } }));

const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { zhCN: moduleZh } = await import("../src/renderer/src/modules/work-modes/i18n");
fx.catalog = { ...zhCN, ...moduleZh } as Record<string, string>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Page = typeof import("../src/renderer/src/modules/work-modes/Page");
type Switching = typeof import("../src/renderer/src/modules/work-modes/switching");
type Store = typeof import("../src/renderer/src/modules/work-modes/store");
type Drafts = typeof import("../src/renderer/src/modules/work-modes/drafts");

/** A fresh preview host for a scenario (`?wm=`), and fresh page/store modules reading it. */
async function open(wm: string | null, over?: (api: Record<string, unknown>) => void) {
  vi.resetModules();
  vi.stubGlobal("location", { search: wm ? `?wm=${wm}` : "" });
  const mockModule = await import("../src/renderer/src/modules/work-modes/mock");
  const { mock } = mockModule;
  const core = {
    projectRecords: () => ({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva" }] } }),
    emitHost: () => {},
  };
  const api = mock.api!(core as never) as Record<string, unknown>;
  over?.(api);
  fx.api = api;
  const page: Page = await import("../src/renderer/src/modules/work-modes/Page");
  const switching: Switching = await import("../src/renderer/src/modules/work-modes/switching");
  const store: Store = await import("../src/renderer/src/modules/work-modes/store");
  const drafts: Drafts = await import("../src/renderer/src/modules/work-modes/drafts");
  return { page, switching, store, drafts, project: (id: string) => mockModule.mockProjectState!(id) };
}

describe("构筑 page", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.calls = [];
    fx.undo = [];
    fx.notices = [];
    fx.enabled = true;
    localStorage.clear();
    fx.features = new Set(["work-modes-v1"]);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  });
  const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0)))); };
  // The page opens on 图 (G3); these cases are about 规则 and the views reached from it, so they start there.
  const render = async (page: Page, view: "rules" | "graph" = "rules") => {
    await act(async () => root.render(h(page.WorkModesPage, { hostId: "local", projectId: "desktop" } as never)));
    await flush();
    const tab = view === "rules" ? [...node.querySelectorAll<HTMLButtonElement>("[data-work-modes-page] button")].find((b) => b.textContent === fx.catalog["work-modes.view.rules"]) : undefined;
    if (tab && tab.getAttribute("aria-checked") !== "true") { await act(async () => tab.click()); await flush(); }
  };
  const q = <E extends HTMLElement = HTMLElement>(sel: string) => node.querySelector<E>(sel);
  const click = (el: HTMLElement | null) => act(async () => { el!.click(); });

  it("without the capability nothing is asked and nothing shows", async () => {
    fx.features = new Set();
    const { page } = await open(null);
    await render(page);
    expect(node.innerHTML).toBe("");
    expect(fx.calls).toEqual([]);
  });

  it("a failed read says 状态未知 with the raw code, never 已关闭", async () => {
    const { page } = await open(null, (api) => { api.workModesList = async () => ({ ok: false, code: "store_wedged_x", message: "x" }); });
    await render(page);
    expect(q("[data-work-modes-page]")!.dataset.workModesPage).toBe("unread");
    expect(node.textContent).toContain("状态未知");
    expect(node.textContent).toContain("store_wedged_x");
    expect(node.textContent).not.toContain("已关闭");
  });

  it("the head: phase, the loadout in use and its meta; 待处理 the host does not know is 「—」", async () => {
    const { page } = await open(null);
    await render(page);
    expect(q("[data-work-mode-phase]")!.dataset.workModePhase).toBe("active");
    const head = q("[data-work-mode-head]")!.textContent!;
    expect(head).toContain("发版");
    expect(head).toContain("v2");
    expect(q("[data-work-mode-head] [data-unknown-count]")!.textContent).toBe(fx.catalog["work-modes.head.unknownCount"]);
    expect(q("[data-work-mode-switch]")!.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("another host's record is read-only: 切换 says why, no rules or history are read", async () => {
    const { page } = await open("foreign");
    await render(page);
    expect(q("[data-work-modes-page]")!.dataset.workModesPage).toBe("foreign");
    expect(q("[data-work-modes-banner=foreign]")).not.toBeNull();
    const sw = q("[data-work-mode-switch]")!;
    expect(sw.outerHTML).toContain(fx.catalog["work-modes.switch.readOnly"]!);
    expect(fx.calls).not.toContain("workModesHistory");
    expect(fx.calls).not.toContain("workModesDetail");
    // Nothing but the list: no history, details or replays of another host's record.
    expect([...new Set(fx.calls)]).toEqual(["workModesList"]);
  });

  it("a blocked host says so with its reason", async () => {
    const { page } = await open("blocked");
    await render(page);
    expect(q("[data-work-modes-banner=blocked]")!.textContent).toContain("policy_store_unreadable");
  });

  it("a switch waits with its effect (unknown as 「—」), runs on the second click, then 撤销 puts back what was in use", async () => {
    const { page, switching, store } = await open(null);
    await render(page);
    await act(async () => switching.pickSwitch("local", "desktop", { kind: "enable", version: 4, name: "专注 UI" }));
    await flush();
    const confirm = q("[data-work-mode-confirm=enable]")!;
    expect(confirm.textContent).toContain("启用「专注 UI」v4");
    expect(q("[data-work-mode-impact]")!.querySelectorAll("[data-unknown-count]")).toHaveLength(1);
    expect(store.headOf("local", "desktop")!.active).toBe(2);
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    expect(store.headOf("local", "desktop")!.active).toBe(4);
    expect(q("[data-work-mode-confirm]")).toBeNull();
    expect(fx.undo).toHaveLength(1);
    expect(fx.undo[0]!.text).toContain("已启用「专注 UI」v4");
    await act(async () => void (await fx.undo[0]!.undo()));
    await flush();
    expect(store.headOf("local", "desktop")!.active).toBe(2);
  });

  it("a conflict shows the raw code and computes the effect again against the fresh read", async () => {
    const { page, switching } = await open("conflict");
    await render(page);
    await act(async () => switching.pickSwitch("local", "desktop", { kind: "disable" }));
    await flush();
    const previews = fx.calls.filter((c) => c === "workModesPreview").length;
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    // Design §5: what moved, not only the code.
    expect(q("[data-work-modes-error]")!.textContent).toContain("其他地方已修改（修订 6 → 7）");
    expect(q("[data-work-mode-confirm=disable]")).not.toBeNull();
    expect(fx.calls.filter((c) => c === "workModesPreview").length).toBe(previews + 1);
    expect(fx.undo).toHaveLength(0);
  });

  it("规则 shows the version in use in the host's order: both concrete, both named, one side any, both any; then priority", async () => {
    const { page } = await open(null);
    await render(page);
    const ids = [...node.querySelectorAll<HTMLElement>("[data-work-mode-rule]")].map((r) => r.dataset.workModeRule);
    expect(ids).toEqual(["tests-to-director", "hold-ui", "node.mika.receive", "quiet-notes"]);
    // Editable here: the member states show as their editor.
    expect(q("[data-work-mode-node-editor] [data-work-mode-node='session:mika']")).not.toBeNull();
  });

  it("历史 names each receipt; a save opens to its differences from the version in use; an unread one is marked", async () => {
    const { page } = await open(null);
    await render(page);
    const tabs = [...node.querySelectorAll<HTMLElement>("[role=radio], button")].filter((b) => b.textContent === fx.catalog["work-modes.view.history"]);
    await click(tabs[0]!);
    await flush();
    const kinds = [...node.querySelectorAll<HTMLElement>("[data-work-mode-receipt]")].map((r) => [r.dataset.workModeReceipt, r.dataset.kind]);
    expect(kinds).toEqual([["6", "save"], ["5", "save"], ["4", "save"], ["3", "activate"], ["2", "save"], ["1", "save"]]);
    expect(q("[data-work-mode-receipt='6']")!.textContent).toContain("!");
    await click(q("[data-work-mode-receipt='5'] button"));
    await flush();
    const diff = q("[data-work-mode-diff]")!.textContent!;
    expect(diff).toContain("与生效版本 v2 的差异");
    expect(diff).toContain("新增规则：满载时改派一次");
    expect(q("[data-work-mode-restore='5']")).not.toBeNull();
  });

  it("an empty project offers 新建 with the desktop templates", async () => {
    const { page } = await open("empty");
    await render(page);
    expect(q("[data-work-modes-empty]")!.textContent).toContain("还没有构筑");
    const create = [...node.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === fx.catalog["work-modes.switch.new"])!;
    await click(create);
    await flush();
    expect(q("[data-work-mode-new]")).not.toBeNull();
    expect([...node.querySelectorAll<HTMLElement>("[data-work-mode-template]")].map((e) => e.dataset.workModeTemplate).sort()).toEqual(["blank", "focus", "release"]);
  });

  // ── Review 2026-12-19 (G1): the switch runs only with its effect for the current head; replays finish it ──

  it("no capability: neither the page nor the title-bar chip shows or asks anything", async () => {
    fx.features = new Set();
    fx.enabled = true;
    const { page } = await open(null);
    const { WorkModesChip } = await import("../src/renderer/src/modules/work-modes/Chip");
    await act(async () => root.render(h("div", {}, h(page.WorkModesPage, { hostId: "local", projectId: "desktop" } as never), h(WorkModesChip, { hostId: "local", projectId: "desktop" }))));
    await flush();
    expect(fx.calls).toEqual([]);
    expect(node.textContent).toBe("");
  });

  it("the chip follows the module switch: off, it shows and asks nothing", async () => {
    fx.enabled = false;
    await open(null);
    const { WorkModesChip } = await import("../src/renderer/src/modules/work-modes/Chip");
    await act(async () => root.render(h(WorkModesChip, { hostId: "local", projectId: "desktop" })));
    await flush();
    expect(fx.calls).toEqual([]);
    expect(node.textContent).toBe("");
  });

  it("while the effect is being computed the switch cannot run, and says why", async () => {
    let finish!: (v: unknown) => void;
    const { page, switching } = await open(null, (a) => { a.workModesPreview = () => new Promise((res) => (finish = res)); });
    await render(page);
    await act(async () => { void switching.pickSwitch("local", "desktop", { kind: "disable" }); });
    await flush();
    const run = q("[data-work-mode-confirm-run]")!;
    expect(run.outerHTML).toContain(fx.catalog["work-modes.confirm.waitImpact"]);
    await click(run);
    await flush();
    await act(async () => finish({ ok: false, code: "unreachable", message: "late" }));
    await flush();
    expect(fx.calls).not.toContain("workModesChange");
    // A failed computation offers 重新计算 and still cannot run.
    expect(q("[data-work-mode-recompute]")).not.toBeNull();
    expect(q("[data-work-mode-confirm-run]")!.outerHTML).toContain(fx.catalog["work-modes.confirm.impactMissing"]);
  });

  it("when the head moves after the effect was computed, it is computed again before it can run", async () => {
    const { page, store, switching } = await open(null);
    await render(page);
    await act(async () => { await switching.pickSwitch("local", "desktop", { kind: "disable" }); });
    await flush();
    const previews = fx.calls.filter((c) => c === "workModesPreview").length;
    const k = "local\ndesktop";
    const cur = store.useWorkModesStore.getState().lists[k]!;
    const before = store.headOf("local", "desktop")!;
    await act(async () => { store.useWorkModesStore.setState({ lists: { [k]: { status: "ok", value: { ...cur.value!, head: { ...before, roster: before.roster + 1 } } } } }); });
    await flush();
    expect(fx.calls.filter((c) => c === "workModesPreview").length).toBe(previews + 1);
    expect(fx.calls).not.toContain("workModesChange");
  });

  it("the switch is sent with the head its effect was computed on", async () => {
    let sent: { expectedRevision: number } | undefined;
    const { page, switching } = await open(null, (a) => { const orig = a.workModesChange as (p: string, o: unknown) => unknown; a.workModesChange = (p: string, o: { expectedRevision: number }) => { sent = o; return orig(p, o); }; });
    await render(page);
    await act(async () => { await switching.pickSwitch("local", "desktop", { kind: "disable" }); });
    await flush();
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    expect(sent?.expectedRevision).toBe(6);
  });

  it("a replayed switch the host answers closes the confirmation and offers 撤销; nothing new is sent", async () => {
    const sent: { actionId: string }[] = [];
    let first = true;
    const { page, switching } = await open(null, (a) => {
      const orig = a.workModesChange as (p: string, o: unknown) => Promise<unknown>;
      a.workModesChange = async (p: string, o: { actionId: string }) => { sent.push(o); const r = await orig(p, o); if (first) { first = false; return { ok: false, code: "unreachable", message: "lost" }; } return r; };
    });
    await render(page);
    await act(async () => { await switching.pickSwitch("local", "desktop", { kind: "disable" }); });
    await flush();
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(q("[data-work-mode-confirm]")).toBeNull();
    expect(q("[data-work-modes-banner=uncertain]")).toBeNull();
    expect(fx.undo.map((u) => u.text)).toEqual([expect.stringContaining(fx.catalog["work-modes.undo.disabled"]!)]);
  });

  it("恢复这一版 is a switch like the others: its effect first, nothing sent before the second click", async () => {
    const { page } = await open(null);
    await render(page);
    const tabs = [...node.querySelectorAll<HTMLElement>("button")].filter((b) => b.textContent === fx.catalog["work-modes.view.history"]);
    await click(tabs[0]!);
    await flush();
    await click(q("[data-work-mode-receipt='5'] button"));
    await flush();
    await click(q("[data-work-mode-restore='5']"));
    await flush();
    expect(fx.calls).not.toContain("workModesChange");
    expect(q("[data-work-mode-confirm=enable]")!.textContent).toContain("启用「发版」v5");
    expect(q("[data-work-mode-impact]")).not.toBeNull();
  });

  it("a failed re-read says 状态未知 with the raw code; the last read is only that, and nothing is written from it", async () => {
    const { page, store } = await open("empty");
    await render(page);
    expect(q("[data-work-modes-page]")!.dataset.workModesPage).toBe("disabled");
    (fx.api as Record<string, unknown>).workModesList = async () => ({ ok: false, code: "new_host_failure", message: "cannot read" });
    await act(async () => { await store.loadList("local", "desktop"); });
    await flush();
    expect(q("[data-work-modes-page]")!.dataset.workModesPage).toBe("unread");
    expect(q("[data-work-mode-phase]")!.dataset.workModePhase).toBe("unknown");
    expect(q("[data-work-mode-last-read]")!.textContent).toContain(fx.catalog["work-modes.head.off"]);
    expect(node.textContent).toContain("new_host_failure");
    expect(q("[data-work-mode-head] [data-work-mode-phase='disabled']")).toBeNull();
    expect(q("[data-work-mode-switch]")!.outerHTML).toContain(fx.catalog["work-modes.switch.stale"]);
  });

  it("the chip after a failed re-read says 状态未知 and why a click does nothing", async () => {
    const { store } = await open(null);
    const { WorkModesChip } = await import("../src/renderer/src/modules/work-modes/Chip");
    await act(async () => root.render(h(WorkModesChip, { hostId: "local", projectId: "desktop" })));
    await flush();
    expect(q("[data-work-modes-chip]")!.textContent).toContain("发版");
    (fx.api as Record<string, unknown>).workModesList = async () => ({ ok: false, code: "host_unread", message: "fail" });
    await act(async () => { await store.loadList("local", "desktop"); });
    await flush();
    const chip = q("[data-work-modes-chip]")!;
    expect(chip.textContent).toContain(fx.catalog["work-modes.stateUnknown"]);
    expect(chip.getAttribute("data-tip")).toContain("host_unread");
    expect(chip.getAttribute("aria-disabled")).toBe("true");
  });

  it("saved loadouts past the first page: 加载更多构筑 reads the next page and keeps the current pick; a refused page leaves the head as read", async () => {
    const asks: (string | null | undefined)[] = [];
    let refuse = false;
    const { page } = await open(null, (a) => {
      const orig = a.workModesList as (p: string, o?: { cursor?: string | null }) => Promise<{ ok: boolean; value: { modes: { items: { id: string; name: string; version: number }[]; nextCursor: string | null } } }>;
      a.workModesList = async (p: string, o?: { cursor?: string | null }) => {
        asks.push(o?.cursor);
        if (o?.cursor && refuse) return { ok: false, code: "page_refused_x", message: "x" };
        const r = await orig(p, o);
        const first = r.value.modes.items[0]!;
        r.value.modes = o?.cursor
          ? { items: [{ ...first, id: "last", name: "第 26 个", version: 4 }], nextCursor: null }
          : { items: [...r.value.modes.items, ...Array.from({ length: 22 }, (_, i) => ({ ...first, id: `x${i}`, name: `item-${i}`, active: false }))], nextCursor: "next" };
        return r;
      };
    });
    await render(page);
    refuse = true;
    await click(q("[data-work-modes-more]"));
    await flush();
    expect(q("[data-work-modes-page]")!.dataset.workModesPage).toBe("active");
    expect(q("[data-work-modes-error]")!.textContent).toContain("page_refused_x");
    refuse = false;
    await click(q("[data-work-modes-more]"));
    await flush();
    expect(asks.filter((c) => c === "next")).toHaveLength(2);
    const options = [...node.querySelectorAll("[data-work-mode-rules-view] select option")].map((o) => o.textContent);
    expect(options.some((o) => o?.startsWith("第 26 个"))).toBe(true);
    expect(q<HTMLSelectElement>("[data-work-mode-rules-view] select")!.value).toBe("2");
    expect(q("[data-work-modes-more]")).toBeNull();
  });

  // ── G2: editing through a draft ──

  const pick = async (el: HTMLSelectElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
  };
  const editRetry = async () => {
    await click(q("[data-work-mode-rule='hold-ui']"));
    expect(q("[data-work-mode-editor='hold-ui']")).not.toBeNull();
    await click(q("[data-work-mode-channel='retry']"));
    await flush();
  };

  it("an edit goes into a draft; 保存 makes a new version, keeps what is in use and drops the draft", async () => {
    const { page, store, drafts } = await open(null);
    await render(page);
    expect(q("[data-work-mode-rules-view]")!.dataset.workModeRulesView).toBe("edit");
    expect(q("[data-work-mode-draft]")).toBeNull();
    await editRetry();
    expect(q("[data-work-mode-draft='release']")).not.toBeNull();
    expect(q("[data-work-mode-draft-count]")!.dataset.workModeDraftCount).toBe("1");
    expect(q("[data-work-mode-showing-draft]")).not.toBeNull();
    expect(fx.calls).not.toContain("workModesChange");
    await click(q("[data-work-mode-save]"));
    await flush();
    expect(q("[data-work-mode-draft]")).toBeNull();
    expect(drafts.draftOf("local", "desktop", "release")).toBeUndefined();
    expect(store.headOf("local", "desktop")).toMatchObject({ revision: 7, active: 2 });
    expect(fx.notices).toEqual(["已保存 v7，正在使用的仍是 v2"]);
    expect(q<HTMLSelectElement>("[data-work-mode-rules-view] select")!.value).toBe("7");
    expect(q("[data-work-mode-rule='hold-ui']")!.textContent).toContain(fx.catalog["work-modes.channel.retry"]!);
  });

  it("保存并启用 shows the effect first; the second click saves and enables; 撤销 puts back what was in use", async () => {
    const { page, store } = await open(null);
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    expect(q("[data-work-mode-draft-confirm] [data-work-mode-impact]")).not.toBeNull();
    expect(fx.calls).toContain("workModesPreview");
    expect(store.headOf("local", "desktop")!.active).toBe(2);
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(store.headOf("local", "desktop")).toMatchObject({ revision: 8, active: 7 });
    expect(q("[data-work-mode-draft]")).toBeNull();
    expect(fx.undo.map((u) => u.text)).toEqual([expect.stringContaining("已启用「发版」v7")]);
    await act(async () => void (await fx.undo[0]!.undo()));
    await flush();
    expect(store.headOf("local", "desktop")!.active).toBe(2);
  });

  it("the host's validation refusal marks the rules it names; the draft stays", async () => {
    const { page, drafts, store } = await open(null);
    await render(page);
    await editRetry();
    await act(async () => drafts.editDraft("local", "desktop", { base: 2, policy: drafts.draftOf("local", "desktop", "release")!.policy }, (p) => ({ ...p, rules: p.rules.map((r) => (r.id === "hold-ui" ? { ...r, name: "冲突规则" } : r)) })));
    await flush();
    await click(q("[data-work-mode-save]"));
    await flush();
    expect(q("[data-work-mode-invalid='ambiguous_rules']")).not.toBeNull();
    expect(q("[data-work-modes-error]")!.textContent).toContain(fx.catalog["work-modes.code.ambiguous_rules"]!);
    expect(node.querySelectorAll("[data-work-mode-rule][data-marked]").length).toBeGreaterThan(0);
    expect(q("[data-work-mode-draft='release']")).not.toBeNull();
    expect(store.headOf("local", "desktop")!.revision).toBe(6);
  });

  it("local checks block saving and say why; a rule can be added and removed (撤销 restores it)", async () => {
    const { page, drafts } = await open(null);
    await render(page);
    await click(q("[data-work-mode-add-rule]"));
    await flush();
    const added = drafts.draftOf("local", "desktop", "release")!.policy.rules.find((r) => r.name === fx.catalog["work-modes.edit.newRule"])!;
    expect(q(`[data-work-mode-editor='${added.id}']`)).not.toBeNull();
    // Every effect back to 继承: nothing set, which the host refuses; saving waits and says why.
    const wake = [...q(`[data-work-mode-editor='${added.id}']`)!.querySelectorAll<HTMLSelectElement>("select")].find((s) => s.getAttribute("aria-label") === fx.catalog["work-modes.edit.wake"])!;
    await pick(wake, "");
    expect(q("[data-work-mode-problems]")!.textContent).toContain(fx.catalog["work-modes.edit.problem.then"]);
    expect(q("[data-work-mode-save]")!.outerHTML).toContain("有 1 条规则需要先改好");
    await click(q(`[data-work-mode-remove-rule='${added.id}']`));
    expect(drafts.draftOf("local", "desktop", "release")!.policy.rules.some((r) => r.id === added.id)).toBe(false);
    await act(async () => void (await fx.undo.at(-1)!.undo()));
    expect(drafts.draftOf("local", "desktop", "release")!.policy.rules.some((r) => r.id === added.id)).toBe(true);
  });

  it("a member's state and receive default edit the draft; the default rule keeps the convention", async () => {
    const { page, drafts } = await open(null);
    await render(page);
    const row = () => q("[data-work-mode-node='session:mika']")!;
    const [state, delivery] = [...row().querySelectorAll<HTMLSelectElement>("select")];
    await pick(state!, "isolation");
    await pick(delivery!, "hold");
    const p = drafts.draftOf("local", "desktop", "release")!.policy;
    expect(p.nodes).toContainEqual({ subject: { session: "mika" }, state: "isolation" });
    expect(p.rules.find((r) => r.id === "node.mika.receive")).toMatchObject({ direction: "receive", source: "any", when: {}, then: { wake: "quiet", join: "offer", delivery: "hold" } });
    expect(q("[data-work-mode-draft-count]")!.dataset.workModeDraftCount).toBe("2");
  });

  // Review 707e1546c (P3): the receive defaults are wide enough for their English labels (「Delivery · Inherit」).
  it("P3: a member's receive defaults use the shared short field width, not a fixed narrow one", async () => {
    const { page } = await open(null);
    await render(page);
    const selects = [...q("[data-work-mode-node='session:mika']")!.querySelectorAll<HTMLSelectElement>("[data-work-mode-node-default]")];
    expect(selects.map((s) => s.dataset.workModeNodeDefault)).toEqual(["delivery", "wake", "join"]);
    for (const s of selects) {
      expect(s.classList.contains("w-36")).toBe(true);
      expect(s.classList.contains("w-24")).toBe(false);
    }
  });

  it("a draft is kept for its loadout across visits; 放弃 offers 撤销", async () => {
    const { page } = await open(null);
    await render(page);
    await editRetry();
    await act(async () => root.unmount());
    root = createRoot(node);
    await render(page);
    expect(q("[data-work-mode-draft='release']")).not.toBeNull();
    await click(q("[data-work-mode-discard]"));
    expect(q("[data-work-mode-draft]")).toBeNull();
    expect(fx.undo.map((u) => u.text)).toEqual([fx.catalog["work-modes.edit.discarded"]]);
    await act(async () => void (await fx.undo[0]!.undo()));
    await flush();
    expect(q("[data-work-mode-draft='release']")).not.toBeNull();
  });

  it("a version this desktop cannot read whole is shown read-only, with no editor", async () => {
    const { page } = await open(null);
    await render(page);
    await pick(q<HTMLSelectElement>("[data-work-mode-rules-view] select")!, "6");
    expect(q("[data-work-mode-unread]")).not.toBeNull();
    expect(q("[data-work-mode-rules-view]")!.dataset.workModeRulesView).toBe("read");
    expect(q("[data-work-mode-add-rule]")).toBeNull();
  });


  // ── Review 2026-12-19 (G2): what is enabled is what was computed; edits during a save survive; refusals bound to what was sent ──

  it("保存并启用: nothing is written while its effect is still being computed", async () => {
    let unlock!: (v: unknown) => void;
    const { page } = await open(null, (a) => { a.workModesPreview = () => new Promise((res) => (unlock = res)); });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    const run = q("[data-work-mode-draft-run]")!;
    expect(run.outerHTML).toContain(fx.catalog["work-modes.confirm.waitImpact"]);
    await click(run);
    await flush();
    await act(async () => unlock({ ok: false, code: "unreachable", message: "slow" }));
    await flush();
    expect(fx.calls).not.toContain("workModesChange");
  });

  it("保存并启用: an edit after the effect was computed asks for 重新计算; then exactly the computed draft is saved", async () => {
    let seen: unknown, sent: unknown;
    const { page } = await open(null, (a) => {
      const prev = a.workModesPreview as (p: string, o: { candidate: { draft?: unknown } }) => unknown;
      const send = a.workModesChange as (p: string, o: { change: { save?: unknown } }) => unknown;
      a.workModesPreview = (p: string, o: { candidate: { draft?: unknown } }) => { seen = o.candidate.draft; return prev(p, o); };
      a.workModesChange = (p: string, o: { change: { save?: unknown } }) => { if (o.change.save) sent = o.change.save; return send(p, o); };
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await pick(q("[data-work-mode-node='session:mika'] select")! as HTMLSelectElement, "isolation");
    expect(q("[data-work-mode-draft-confirm]")!.dataset.workModeDraftConfirm).toBe("outdated");
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(sent).toBeUndefined();
    await click(q("[data-work-mode-recompute]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(sent).toEqual(seen);
    expect((sent as { nodes: unknown[] }).nodes).toContainEqual({ subject: { session: "mika" }, state: "isolation" });
  });

  it("an edit made while a save is on its way stays in the draft, now based on the saved revision", async () => {
    let finish!: () => Promise<void>;
    const { page, drafts } = await open(null, (a) => {
      const send = a.workModesChange as (p: string, o: unknown) => Promise<unknown>;
      a.workModesChange = (p: string, o: unknown) => new Promise((res) => (finish = async () => res(await send(p, o))));
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save]"));
    await flush();
    await pick(q("[data-work-mode-node='session:mika'] select")! as HTMLSelectElement, "isolation");
    const later = drafts.draftOf("local", "desktop", "release")!.policy;
    await act(async () => { await finish(); });
    await flush();
    expect(drafts.draftOf("local", "desktop", "release")).toMatchObject({ base: 7, policy: later });
    expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedKept"]!.replace("{version}", "7")]);
  });

  it("a refusal without a usable place keeps the code and the host's own message at the top", async () => {
    const { page } = await open(null, (a) => { a.workModesChange = async () => ({ ok: false, code: "invalid_work_mode", message: "Backend detail 971", details: { rules: ["hold-ui"], path: "rules[100]" } }); });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save]"));
    await flush();
    expect(q("[data-work-modes-error]")!.textContent).toContain("Backend detail 971");
    expect(q("[data-work-modes-error]")!.textContent).toContain("invalid_work_mode");
    expect(node.querySelectorAll("[data-work-mode-rule][data-marked]")).toHaveLength(0);
  });

  it("a refusal that arrives after the draft changed marks nothing; an edit clears earlier marks", async () => {
    let finish!: (v: unknown) => void;
    const { page } = await open(null, (a) => { a.workModesChange = () => new Promise((res) => (finish = res)); });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save]"));
    await flush();
    await click(q("[data-work-mode-channel='followUp']"));
    await flush();
    await act(async () => finish({ ok: false, code: "invalid_work_mode", message: "late", details: { rules: ["hold-ui"] } }));
    await flush();
    expect(q("[data-work-mode-rule='hold-ui'][data-marked]")).toBeNull();
    expect(q("[data-work-mode-invalid]")).toBeNull();
  });

  it("保存并启用 stops at the save when the project moved in between, and says from what to what", async () => {
    const { page, store } = await open(null, (a) => {
      const list = a.workModesList as (p: string, o?: unknown) => Promise<{ ok: boolean; value: { head: { revision: number; roster: number } } }>;
      let saves = 0;
      const send = a.workModesChange as (p: string, o: { change: { save?: unknown } }) => Promise<unknown>;
      a.workModesChange = async (p: string, o: { change: { save?: unknown } }) => { if (o.change.save) saves++; return send(p, o); };
      a.workModesList = async (p: string, o?: unknown) => { const r = await list(p, o); if (saves) r.value.head = { ...r.value.head, revision: r.value.head.revision + 1, roster: r.value.head.roster + 1 }; return r; };
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(fx.calls.filter((c) => c === "workModesChange")).toHaveLength(1);
    expect(store.headOf("local", "desktop")!.active).toBe(2);
    expect(q("[data-work-modes-error]")!.textContent).toContain("其他地方已修改（修订 7 → 8）");
    expect(fx.undo).toHaveLength(0);
  });

  // ── Review 707e1546c: writes never overwrite someone else's later change ──

  type Send = (projectId: string, command: Record<string, any>) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  it("P1-1: the save's own answer already shows someone else's switch: it stops at the save, nothing more is written", async () => {
    const ops: string[] = [];
    const { page, store } = await open(null, (api) => {
      const send = api.workModesChange as Send;
      api.workModesChange = (async (p, o) => {
        const r = await send(p, o);
        ops.push(o.change.save ? "save" : JSON.stringify(o.change));
        if (o.change.save && r.ok) {
          const h0 = r.value.head;
          const later = await send(p, { expectedRevision: h0.revision, expectedRoster: h0.roster, expectedDirectorEpoch: h0.directorEpoch, actionId: "other-owner-v4", change: { activate: { version: 4 } } });
          r.value.head = later.value.head;
        }
        return r;
      }) satisfies Send;
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(ops).toEqual(["save"]);
    expect(store.headOf("local", "desktop")!.active).toBe(4);
    expect(q("[data-work-modes-error]")!.textContent).toContain("其他地方已修改（修订 7 → 8）");
  });

  it("P1-2: an earlier 撤销 is fenced with the head its switch left: after someone else's switch it writes nothing over it", async () => {
    const { page, switching, store } = await open(null);
    await render(page);
    await act(async () => switching.pickSwitch("local", "desktop", { kind: "enable", version: 4, name: "专注 UI" }));
    await flush();
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    const after = store.headOf("local", "desktop")!;
    expect(fx.undo).toHaveLength(1);
    const other = await ((fx.api as Record<string, unknown>).workModesChange as Send)("desktop", { ...store.fenceOf(after), actionId: "other-owner-v5", change: { activate: { version: 5 } } });
    expect(other.ok).toBe(true);
    await act(async () => { await store.loadList("local", "desktop"); });
    let err = "";
    await act(async () => { try { await fx.undo[0]!.undo(); } catch (e) { err = String(e); } });
    await flush();
    expect(store.headOf("local", "desktop")!.active).toBe(5);
    expect(err).toContain(fx.catalog["work-modes.undo.moved"]);
  });

  it("P1-2: a replayed switch whose answer shows a later change offers no 撤销 and says what is in use now", async () => {
    let first: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    let send: Send = async () => null;
    const { page, switching, store } = await open(null, (api) => {
      send = api.workModesChange as Send;
      api.workModesChange = (async (p, o) => {
        const r = await send(p, o);
        if (!first) { first = r; return { ok: false, code: "unreachable", message: "lost" }; }
        return r;
      }) satisfies Send;
    });
    await render(page);
    await act(async () => switching.pickSwitch("local", "desktop", { kind: "enable", version: 4, name: "专注 UI" }));
    await flush();
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
    const other = await send("desktop", { ...store.fenceOf(first.value.head), actionId: "other-owner-v5", change: { activate: { version: 5 } } });
    expect(other.ok).toBe(true);
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    expect(store.headOf("local", "desktop")!.active).toBe(5);
    expect(fx.undo).toHaveLength(0);
    expect(fx.notices.join(" ")).toContain("之后其他地方又改了，现在是「");
    expect(q("[data-work-mode-confirm]")).toBeNull();
  });

  // Review 707e1546c (P2-3): the save step of 保存并启用 lost its reply; the replay saves, says it is not enabled yet and
  // puts enabling it up for confirmation (its effect computed now); later edits stay in the draft.
  it.each([false, true])("P2-3: 保存并启用's lost save, replayed: 已保存、尚未启用 and its switch waits for confirmation (edited meanwhile: %s)", async (edited) => {
    const sent: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    let first = true;
    const { page, store, drafts } = await open(null, (api) => {
      const send = api.workModesChange as Send;
      api.workModesChange = (async (p, o) => {
        sent.push(o);
        const r = await send(p, o);
        if (first) { first = false; return { ok: false, code: "unreachable", message: "lost" }; }
        return r;
      }) satisfies Send;
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
    if (edited) await act(async () => drafts.editDraft("local", "desktop", drafts.draftOf("local", "desktop", "release")!, (p) => ({ ...p, name: "later" })));
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.actionId).toBe(sent[0]!.actionId);
    expect(store.headOf("local", "desktop")!.active).toBe(2);
    expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedReplayed"]!.replace("{version}", "7")]);
    expect(q("[data-work-mode-confirm]")).not.toBeNull();
    const draft = drafts.draftOf("local", "desktop", "release");
    if (edited) expect([draft?.base, draft?.policy.name]).toEqual([7, "later"]);
    else expect(draft).toBeUndefined();
  });

  // ── Review 8dfcf4e2b: every write carries the precondition it captured; 撤销 is a token of its own operation ──

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type AnyApi = Record<string, any>;
  /** Pick a switch (关闭, 恢复这一版 v5, 启用 v4) or 保存并启用 a draft, up to its computed effect; then run it. */
  const runWrite = async (page: Page, switching: Switching, path: "off" | "restore" | "switch" | "save", version = 4) => {
    await render(page);
    if (path === "save") {
      await editRetry();
      await click(q("[data-work-mode-save-enable]"));
      await flush();
      await click(q("[data-work-mode-draft-run]"));
      await flush();
      return;
    }
    if (path === "restore") {
      const tab = [...node.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === fx.catalog["work-modes.view.history"])!;
      await click(tab);
      await flush();
      await click(q("[data-work-mode-receipt='5'] button"));
      await flush();
      await click(q("[data-work-mode-restore='5']"));
      await flush();
    } else {
      await act(async () => switching.pickSwitch("local", "desktop", path === "off" ? { kind: "disable" } : { kind: "enable", version, name: "专注 UI" }));
      await flush();
    }
    expect(q("[data-work-mode-impact]")).not.toBeNull();
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
  };

  it.each([
    ["off", "roster", "replay"], ["restore", "directorEpoch", "replay"], ["save", "roster", "replay"], ["switch", "directorEpoch", "response"],
    ["switch", "roster", "after"], ["off", "roster", "after"], ["restore", "directorEpoch", "after"], ["save", "directorEpoch", "after"],
  ] as const)("P1: %s, then the %s moves (%s): 撤销 never writes over it", async (path, field, when) => {
    let late = false;
    const sent: [number, number, number | null][] = [];
    const { page, store, switching, project } = await open(null, (api) => {
      const send = api.workModesChange as Send;
      api.workModesChange = (async (id, c) => {
        const res = await send(id, c);
        const isSwitch = c.change === "disable" || "activate" in c.change;
        sent.push([c.expectedRevision, c.expectedRoster, c.expectedDirectorEpoch]);
        if (isSwitch && !late) {
          late = true;
          if (when === "replay") return { ok: false, code: "unreachable", message: "lost" };
          if (when === "response") { project(id)[field]! += 1; return { ...res, value: { ...res.value, head: { ...res.value.head, [field]: project(id)[field] } } }; }
        }
        return res;
      }) satisfies Send;
    });
    await runWrite(page, switching, path);
    const p = project("desktop");
    if (when !== "response") p[field]! += 1;
    if (when === "replay") {
      expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
      await click(q("[data-work-modes-banner=uncertain] button"));
      await flush();
    } else if (when === "after") {
      await act(async () => { await store.loadList("local", "desktop"); });
      await flush();
    }
    const now = [p.revision, p.active];
    const writes = sent.length;
    let error = "";
    if (fx.undo.length) await act(async () => { try { await fx.undo[0]!.undo(); } catch (e) { error = String(e); } });
    await flush();
    expect([p.revision, p.active]).toEqual(now);
    // Moved before 撤销 was offered: none is; moved after: it is void and sends nothing.
    if (when === "after") {
      expect(fx.undo).toHaveLength(1);
      expect(error).toContain(fx.catalog["work-modes.undo.moved"]);
      expect(sent).toHaveLength(writes);
    } else {
      expect(fx.undo).toHaveLength(0);
      expect(fx.notices.join(" ")).toContain("之后其他地方又改了");
    }
  });

  it("P2: 放弃's 撤销 is void once a new draft started; the new draft stays and it says why", async () => {
    const { page, drafts } = await open(null);
    const get = () => drafts.draftOf("local", "desktop", "release");
    await render(page);
    await editRetry();
    const first = JSON.stringify(get()?.policy);
    await click(q("[data-work-mode-discard]"));
    await flush();
    expect(get()).toBeUndefined();
    if (!q("[data-work-mode-editor='hold-ui']")) await click(q("[data-work-mode-rule='hold-ui']"));
    const other = [...node.querySelectorAll<HTMLElement>("[data-work-mode-channel]")].find((el) => el.dataset.workModeChannel !== "retry")!;
    await click(other);
    await flush();
    const second = JSON.stringify(get()?.policy);
    expect(second).not.toEqual(first);
    let error = "";
    await act(async () => { try { await fx.undo[0]!.undo(); } catch (e) { error = String(e); } });
    await flush();
    expect(JSON.stringify(get()?.policy)).toBe(second);
    expect(error).toContain(fx.catalog["work-modes.edit.restoreRefused"]);
  });

  it("P2: 放弃's 撤销 puts the draft back while nothing changed", async () => {
    const { page, drafts } = await open(null);
    await render(page);
    await editRetry();
    const first = JSON.stringify(drafts.draftOf("local", "desktop", "release")?.policy);
    await click(q("[data-work-mode-discard]"));
    await act(async () => { await fx.undo[0]!.undo(); });
    await flush();
    expect(JSON.stringify(drafts.draftOf("local", "desktop", "release")?.policy)).toBe(first);
  });

  it.each(["implicit", "explicit", "pending", "draft", "roster"] as const)("P2: 预演 — the select, the request and the result stay one choice when things move (%s)", async (mode) => {
    let hold = false;
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const asks: AnyApi[] = [];
    const { page, store, drafts, project } = await open(null, (api) => {
      const ask = api.workModesPreview as Send;
      api.workModesPreview = (async (id, sent) => { asks.push(sent.candidate); const out = await ask(id, sent); if (hold) await wait; return out; }) satisfies Send;
    });
    await render(page);
    if (mode === "draft") await editRetry();
    await toPreview();
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    const selects = () => [...node.querySelectorAll<HTMLSelectElement>("[data-work-mode-preview-form] select")];
    const label = fx.catalog[mode === "draft" ? "work-modes.preview.vsDraft" : "work-modes.preview.vsVersion"];
    await click([...node.querySelectorAll<HTMLButtonElement>("[data-work-mode-preview-form] button")].find((b) => b.textContent === label)!);
    await flush();
    const version = () => selects().find((s) => [...s.options].some((o) => o.value === "2"));
    if (mode === "explicit") await pick(version()!, "5");
    hold = mode === "pending" || mode === "draft";
    await run();
    expect(asks).toHaveLength(1);
    const head = store.headOf("local", "desktop")!;
    const api = fx.api as AnyApi;
    if (mode === "draft") {
      const d = drafts.draftOf("local", "desktop", "release")!;
      act(() => drafts.editDraft("local", "desktop", d, (p) => ({ ...p, name: "Another draft" })));
    } else if (mode === "roster") {
      project("desktop").roster += 1;
    } else {
      const base = (await api.workModesDetail("desktop", 5)).value.command.change.save;
      const body = mode === "pending" ? { activate: { version: 4 } } : { save: mode === "implicit" ? { ...base, id: "staging", name: "Staging" } : { ...base, name: "Release Head" } };
      expect((await api.workModesChange("desktop", { ...store.fenceOf(head), change: body, actionId: "other-window-33" })).ok).toBe(true);
    }
    await act(async () => { await store.loadList("local", "desktop"); });
    hold = false;
    await act(async () => release());
    await flush();
    const shown = () => q("[data-work-mode-preview-side='candidate']");
    expect(shown()).toBeNull();
    expect(q("[data-work-mode-preview-outdated]")).not.toBeNull();
    if (mode === "explicit" || mode === "implicit") {
      await run();
      expect(String(asks.at(-1)!.version)).toBe(version()!.value);
      expect(shown()).not.toBeNull();
    }
  });

  it.each(["off", "restore", "switch"] as const)("P1: %s is sent with the head its effect was computed on; moved meanwhile, the host refuses it", async (path) => {
    let send: Send = async () => null;
    const sent: number[] = [];
    const { page, store, switching } = await open(null, (api) => {
      send = api.workModesChange as Send;
      api.workModesChange = (async (p, o) => { sent.push(o.expectedRevision); return send(p, o); }) satisfies Send;
    });
    await render(page);
    if (path === "restore") {
      await click([...node.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === fx.catalog["work-modes.view.history"])!);
      await flush();
      await click(q("[data-work-mode-receipt='5'] button"));
      await flush();
      await click(q("[data-work-mode-restore='5']"));
    } else {
      await act(async () => switching.pickSwitch("local", "desktop", path === "off" ? { kind: "disable" } : { kind: "enable", version: 5, name: "专注 UI" }));
    }
    await flush();
    expect(q("[data-work-mode-impact]")).not.toBeNull();
    expect((await send("desktop", { ...store.fenceOf(store.headOf("local", "desktop")!), actionId: "other", change: { activate: { version: 4 } } })).ok).toBe(true);
    await click(q("[data-work-mode-confirm-run]"));
    await flush();
    expect(sent[0]).toBe(6);
    expect(store.headOf("local", "desktop")!.active).toBe(4);
  });

  it.each(["enabledElsewhere", "previewFailed", "refreshFailed", "unreachable", "beforeActivation"] as const)("P2: 保存并启用's save replayed (%s): says only what the host's answer says", async (stage) => {
    let first = true, breakRead = false;
    let send: Send = async () => null, rawList: Send = async () => null;
    const sent: AnyApi[] = [];
    const { page, store } = await open(null, (api) => {
      send = api.workModesChange as Send;
      rawList = api.workModesList as Send;
      const pv = api.workModesPreview as Send;
      api.workModesPreview = (async (...a) => (breakRead && stage === "previewFailed" ? { ok: false, code: "unavailable_in_review", message: "fixture" } : pv(...a))) satisfies Send;
      api.workModesList = (async (...a) => (breakRead && stage === "refreshFailed" ? { ok: false, code: "list_unavailable", message: "fixture" } : rawList(...a))) satisfies Send;
      api.workModesChange = (async (p, o) => {
        sent.push(o);
        const r = await send(p, o);
        if (first) { first = false; return { ok: false, code: "unreachable", message: "lost" }; }
        return r;
      }) satisfies Send;
    });
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
    const other = async (version: number) => {
      const state = (await rawList("desktop", {})).value.head;
      expect((await send("desktop", { ...store.fenceOf(state), actionId: `external-${version}`, change: { activate: { version } } })).ok).toBe(true);
    };
    if (stage === "enabledElsewhere") await other(7);
    breakRead = true;
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    const runButton = q("[data-work-mode-confirm-run]");
    const enabled = !!runButton && runButton.getAttribute("aria-disabled") !== "true";
    expect(sent[1]).toEqual(sent[0]);
    expect(fx.notices.join("")).not.toContain("已在页面上方重新计算");
    if (stage === "enabledElsewhere") {
      expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedReplayedInUse"]!.replace("{version}", "7")]);
      expect(enabled).toBe(false);
    } else if (stage === "previewFailed" || stage === "refreshFailed") {
      expect(enabled).toBe(false);
    } else if (stage === "beforeActivation") {
      await other(4);
      await click(q("[data-work-mode-confirm-run]"));
      await flush();
      expect((await rawList("desktop", {})).value.head.active).toBe(4);
      expect(sent[2]?.expectedRevision).toBe(7);
    } else {
      expect(enabled).toBe(true);
    }
  });

  // ── Review 3d28c779c ──

  /** A host whose list reads first apply another window's 启用 vN (between a write's answer and the read after it). */
  const withLateSwitch = (calls: AnyApi[], lose = false) => {
    let raw: Send = async () => null, rawRead: Send = async () => null, first = lose;
    const plan: { version: number | null } = { version: null };
    const external = async (version: number) => {
      const head = (await rawRead("desktop", {})).value.head;
      expect((await raw("desktop", { expectedRevision: head.revision, expectedRoster: head.roster, expectedDirectorEpoch: head.directorEpoch, actionId: `other-${version}`, change: { activate: { version } } })).ok).toBe(true);
    };
    const over = (api: Record<string, unknown>) => {
      raw = api.workModesChange as Send;
      rawRead = api.workModesList as Send;
      api.workModesChange = (async (p, c) => {
        calls.push(c);
        const r = await raw(p, c);
        if (first) { first = false; return { ok: false, code: "unreachable", message: "lost" }; }
        return r;
      }) satisfies Send;
      api.workModesList = (async (...a) => {
        if (plan.version !== null) { const v = plan.version; plan.version = null; await external(v); }
        return rawRead(...a);
      }) satisfies Send;
    };
    return { over, plan, external };
  };

  it.each(["alreadyDuringRefresh", "leftDuringRefresh"] as const)("P2-3: a replayed save of 保存并启用 says what the read after its answer shows (%s)", async (mode) => {
    const calls: AnyApi[] = [];
    const late = withLateSwitch(calls, true);
    const { page, store } = await open(null, late.over);
    await render(page);
    await editRetry();
    await click(q("[data-work-mode-save-enable]"));
    await flush();
    await click(q("[data-work-mode-draft-run]"));
    await flush();
    if (mode === "leftDuringRefresh") await late.external(7);
    late.plan.version = mode === "leftDuringRefresh" ? 4 : 7;
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    expect(calls[1]).toEqual(calls[0]);
    const runButton = q("[data-work-mode-confirm-run]");
    const enabled = !!runButton && runButton.getAttribute("aria-disabled") !== "true";
    if (mode === "alreadyDuringRefresh") {
      expect(store.headOf("local", "desktop")!.active).toBe(7);
      expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedReplayedInUse"]!.replace("{version}", "7")]);
      expect(enabled).toBe(false);
    } else {
      expect(store.headOf("local", "desktop")!.active).toBe(4);
      expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedReplayed"]!.replace("{version}", "7")]);
      expect(q("[data-work-mode-confirm]")).not.toBeNull();
    }
  });

  it.each(["ordinary", "both"] as const)("P2-3: a save says what the read after its answer shows, not the answer's head (%s)", async (mode) => {
    const calls: AnyApi[] = [];
    const late = withLateSwitch(calls);
    const { page, store } = await open(null, late.over);
    await render(page);
    await editRetry();
    if (mode === "both") { await click(q("[data-work-mode-save-enable]")); await flush(); }
    late.plan.version = mode === "both" ? 7 : 4;
    await click(q(mode === "both" ? "[data-work-mode-draft-run]" : "[data-work-mode-save]"));
    await flush();
    expect(calls).toHaveLength(1);
    expect(store.headOf("local", "desktop")!.revision).toBe(8);
    if (mode === "ordinary") {
      expect(fx.notices).toEqual([fx.catalog["work-modes.edit.saved"]!.replace("{version}", "7").replace("{active}", "4")]);
    } else {
      expect(q("[data-work-modes-error]")).toBeNull();
      expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedReplayedInUse"]!.replace("{version}", "7")]);
    }
  });

  it("P2-3: a save whose re-read fails says only that it was saved", async () => {
    let failRead = false;
    const { page } = await open(null, (api) => {
      const read = api.workModesList as Send;
      api.workModesList = (async (...a) => (failRead ? { ok: false, code: "list_unavailable", message: "x" } : read(...a))) satisfies Send;
    });
    await render(page);
    await editRetry();
    failRead = true;
    await click(q("[data-work-mode-save]"));
    await flush();
    expect(fx.notices).toEqual([fx.catalog["work-modes.edit.savedUnknown"]!.replace("{version}", "7")]);
  });

  it.each([false, true])("P2-2: 新建构筑's lost reply, replayed: saved once, said so, the form closes unless edited since (edited: %s)", async (edited) => {
    let first = true;
    const sent: AnyApi[] = [];
    const { page } = await open("empty", (api) => {
      const orig = api.workModesChange as Send;
      api.workModesChange = (async (p, c) => {
        sent.push(c);
        const r = await orig(p, c);
        if (first) { first = false; return { ok: false, code: "unreachable", message: "lost" }; }
        return r;
      }) satisfies Send;
    });
    await render(page);
    await click([...node.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === fx.catalog["work-modes.switch.new"])!);
    await flush();
    const type = (text: string) => act(() => {
      const field = q<HTMLInputElement>("[data-work-mode-new] input")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    type("Build A");
    await click(q("[data-work-mode-new] button[type=submit]"));
    await flush();
    expect(q("[data-work-modes-banner=uncertain]")).not.toBeNull();
    expect(q("[data-work-mode-new] [role=alert]")).not.toBeNull();
    if (edited) type("Build B");
    await click(q("[data-work-modes-banner=uncertain] button"));
    await flush();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(fx.notices).toEqual([fx.catalog["work-modes.saved"]!.replace("{name}", "Build A").replace("{version}", "1")]);
    if (edited) {
      expect(q<HTMLInputElement>("[data-work-mode-new] input")!.value).toBe("Build B");
      expect(q("[data-work-mode-new] [role=alert]")).toBeNull();
    } else {
      expect(q("[data-work-mode-new]")).toBeNull();
    }
    const modes = (await (fx.api as AnyApi).workModesList("desktop")).value.modes.items;
    expect(modes.map((m: { name: string }) => m.name)).toEqual(["Build A"]);
  });

  // ── G4: 预演 ──

  const toPreview = async () => {
    const tab = [...node.querySelectorAll<HTMLButtonElement>("[data-work-modes-page] button")].find((b) => b.textContent === fx.catalog["work-modes.view.preview"])!;
    await click(tab);
    await flush();
    expect(q("[data-work-mode-preview]")).not.toBeNull();
  };
  const run = async () => { await click(q("[data-work-mode-preview-run]")); await flush(); };
  type Previewing = typeof import("../src/renderer/src/modules/work-modes/previewing");

  it("预演 says it only computes; without a sample it waits and says why; nothing is asked", async () => {
    const { page } = await open(null);
    await render(page);
    await toPreview();
    expect(q("[data-work-mode-preview]")!.textContent).toContain(fx.catalog["work-modes.preview.note"]);
    expect(q("[data-work-mode-preview-run]")!.outerHTML).toContain(fx.catalog["work-modes.preview.needSample"]);
    // The recent events are read as samples to pick.
    expect(fx.calls).toContain("workModesTraffic");
    expect(fx.calls).not.toContain("workModesPreview");
  });

  it("a recent event against 关闭: in use holds it (member in focus, rules hit), off is as usual; the effect of switching shows; a hit opens in 规则", async () => {
    const { page } = await open(null);
    await render(page);
    await toPreview();
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    await run();
    expect(q("[data-work-mode-preview-side='current'] [data-work-mode-preview-effect]")!.dataset.workModePreviewEffect).toBe("hold");
    expect(q("[data-work-mode-preview-side='candidate'] [data-work-mode-preview-effect]")!.dataset.workModePreviewEffect).toBe("unchanged");
    expect(q("[data-work-mode-preview-side='current']")!.textContent).toContain("target_focus");
    expect(q("[data-work-mode-preview-impact] [data-unknown-count]")).not.toBeNull();
    const hit = q<HTMLButtonElement>("[data-work-mode-preview-side='current'] [data-work-mode-preview-hit='hold-ui']")!;
    expect(hit.textContent).toBe("发版期间给 UI 的委托暂存");
    await click(hit);
    await flush();
    expect(q("[data-work-mode-rules-view]")).not.toBeNull();
    expect(q<HTMLSelectElement>("[data-work-mode-rules-view] select")!.value).toBe("2");
    expect(q("[data-work-mode-editor='hold-ui']")).not.toBeNull();
  });

  it("against the draft: the draft's member state decides the right column", async () => {
    const { page, drafts } = await open(null);
    const previewing: Previewing = await import("../src/renderer/src/modules/work-modes/previewing");
    await render(page);
    await editRetry();
    const base = drafts.draftOf("local", "desktop", "release")!;
    await act(async () => drafts.editDraft("local", "desktop", { base: base.base, policy: base.policy }, (p) => ({ ...p, nodes: [{ subject: { session: "mika" }, state: "isolation" }] })));
    await toPreview();
    await act(async () => previewing.setPreviewForm("local", "desktop", { source: "alden", target: "mika", channel: "delegate", compare: "draft" }));
    await flush();
    await run();
    expect(q("[data-work-mode-preview-side='candidate']")!.textContent).toContain("草稿 · 发版");
    expect(q("[data-work-mode-preview-side='candidate'] [data-work-mode-preview-effect]")!.dataset.workModePreviewEffect).toBe("reject");
  });

  it("what the host cannot tell yet shows 待确认 with its codes, never 照常", async () => {
    const { page } = await open(null);
    const previewing: Previewing = await import("../src/renderer/src/modules/work-modes/previewing");
    await render(page);
    await toPreview();
    await act(async () => previewing.setPreviewForm("local", "desktop", { eventId: "ev-404" }));
    await flush();
    await run();
    const right = q("[data-work-mode-preview-side='candidate']")!;
    expect(right.querySelector<HTMLElement>("[data-work-mode-preview-effect]")!.dataset.workModePreviewEffect).toBe("uncertain");
    expect(right.textContent).toContain("event_not_found");
  });

  it("a different preview event cannot inherit a result, and an answer for the earlier one does not land", async () => {
    let release: (() => void) | null = null;
    const { page } = await open(null, (api) => {
      const real = api.workModesPreview as (...a: unknown[]) => Promise<unknown>;
      api.workModesPreview = (...a: unknown[]) => new Promise((res) => { release = () => res(real(...a)); });
    });
    const previewing: Previewing = await import("../src/renderer/src/modules/work-modes/previewing");
    await render(page);
    await toPreview();
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    await click(q("[data-work-mode-preview-run]"));
    await act(async () => previewing.setPreviewForm("local", "desktop", { eventId: "ev-404" }));
    await act(async () => { release!(); });
    await flush();
    expect(q("[data-work-mode-preview-side='current']")).toBeNull();
    // A result shown, then the event changed: it goes.
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    await click(q("[data-work-mode-preview-run]"));
    await act(async () => { release!(); });
    await flush();
    expect(q("[data-work-mode-preview-side='current']")).not.toBeNull();
    await act(async () => previewing.setPreviewForm("local", "desktop", { eventId: "ev-404" }));
    await flush();
    expect(q("[data-work-mode-preview-side='current']")).toBeNull();
  });

  it.each([
    ["alden", "eva", "denied", "work-modes.preview.stillDenied", "director_request_required"],
    ["lead", "mika", "pendingReview", "work-modes.preview.stillReview", null],
  ] as const)("unchanged never headlines a refusal or a pending review (%s → %s)", async (source, target, kind, key, code) => {
    const { page } = await open(null);
    const previewing: Previewing = await import("../src/renderer/src/modules/work-modes/previewing");
    await render(page);
    await toPreview();
    await act(async () => previewing.setPreviewForm("local", "desktop", { source, target, channel: "delegate", compare: "disable" }));
    await flush();
    await run();
    const right = q("[data-work-mode-preview-side='candidate']")!;
    const tag = right.querySelector<HTMLElement>("[data-work-mode-preview-effect]")!;
    expect(tag.dataset.workModePreviewEffect).toBe(kind);
    expect(tag.textContent).toBe(fx.catalog[key]);
    expect(tag.textContent).not.toBe(fx.catalog["work-modes.effect.unchanged"]);
    expect(right.querySelector("[data-work-mode-preview-loadout='unchanged']")!.textContent).toBe(fx.catalog["work-modes.preview.loadoutKeeps"]);
    if (code) expect(right.textContent).toContain(code);
    expect(q("[data-work-mode-preview-impact] h3")!.textContent).toBe(fx.catalog["work-modes.preview.impactOff"]);
  });

  // Review 707e1546c (P2-2): what the result was computed for changed elsewhere (no form change): it goes, with a note.
  it("P2-2: someone else's switch drops the result (no link into the wrong version); computing again shows the new state", async () => {
    const { page, store } = await open(null);
    await render(page);
    await toPreview();
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    await run();
    expect(q("[data-work-mode-preview-side='current'] [data-work-mode-preview-hit='hold-ui']")).not.toBeNull();
    const other = await ((fx.api as Record<string, unknown>).workModesChange as Send)("desktop", { ...store.fenceOf(store.headOf("local", "desktop")!), actionId: "other-owner-v4", change: { activate: { version: 4 } } });
    expect(other.ok).toBe(true);
    await act(async () => { await store.loadList("local", "desktop"); });
    await flush();
    expect(q("[data-work-mode-preview-side='current']")).toBeNull();
    expect(q("[data-work-mode-preview-hit]")).toBeNull();
    expect(q("[data-work-mode-preview-outdated]")!.textContent).toBe(fx.catalog["work-modes.preview.outdated"]);
    await run();
    expect(q("[data-work-mode-preview-side='current']")!.textContent).toContain("v4");
  });

  it("P2-2: editing the compared draft drops the result and its links to removed rules", async () => {
    const { page, drafts } = await open(null);
    const previewing: Previewing = await import("../src/renderer/src/modules/work-modes/previewing");
    await render(page);
    await editRetry();
    await toPreview();
    await act(async () => previewing.setPreviewForm("local", "desktop", { source: "alden", target: "mika", channel: "delegate", compare: "draft" }));
    await run();
    expect(q("[data-work-mode-preview-side='candidate']")).not.toBeNull();
    const d = drafts.draftOf("local", "desktop", "release")!;
    await act(async () => drafts.editDraft("local", "desktop", d, (v) => ({ ...v, nodes: [{ subject: { session: "mika" }, state: "isolation" }], rules: v.rules.filter((r) => r.id !== "hold-ui") })));
    await flush();
    expect(q("[data-work-mode-preview-side='candidate']")).toBeNull();
    expect(q("[data-work-mode-preview-hit='hold-ui']")).toBeNull();
    expect(q("[data-work-mode-preview-outdated]")).not.toBeNull();
    await run();
    expect(q("[data-work-mode-preview-side='candidate'] [data-work-mode-preview-effect]")!.dataset.workModePreviewEffect).toBe("reject");
  });

  it("a refused preview shows the host's raw code", async () => {
    const { page } = await open(null, (api) => { api.workModesPreview = async () => ({ ok: false, code: "preview_wedged_x", message: "x" }); });
    await render(page);
    await toPreview();
    await pick(q<HTMLSelectElement>("[data-work-mode-preview-form] select")!, "ev-9");
    await run();
    expect(q("[data-work-mode-preview] [role=alert]")!.textContent).toContain("preview_wedged_x");
  });
});
