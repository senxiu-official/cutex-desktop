// @vitest-environment jsdom
// 项目 › 记忆 with memory-revert-v1, the whole page (review of fd1504157): an undo / forget whose result cutex has not
// settled is kept on the page's 结果未确认的操作 with 重试 (same request, same actionId) even when it started in a row's
// 版本记录 or the toast's 撤销 and that row is gone; while a forget is not settled its text is hidden (never 已永久忘记),
// settling it forgets it for good or brings the text back; and a read that was on its way when a forget changed is
// dropped (the row's text and the search cache). Against the projects module's mock (cutex's rules), with the version
// action and the file read wrapped to hold or answer as each case needs.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ api: null as any, toast: vi.fn(), offerUndo: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }), translate: (k: string) => k }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (select: (s: any) => unknown) => select({ hosts: { active: "local" } }),
  sidebarOf: () => ({ active: [] }),
  hostApi: () => fx.api,
}));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: ({ text }: { text: string }) => h("pre", { "data-md": "" }, text) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  InfoTip: () => null, Loading: () => null, Toggle: () => null,
  ErrorNote: ({ children, onRetry }: { children: string; onRetry: () => void }) =>
    h("p", { role: "alert" }, children, h("button", { onClick: onRetry, "data-error-retry": "" }, "hostAction.retry")),
}));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: fx.toast }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo }));
vi.mock("../src/renderer/src/lib/projectOpen", () => ({ openProject: vi.fn() }));
import { ProjectMemoryPage } from "../src/renderer/src/components/projectMemory/MemoryPage";
import { memoryApi } from "../src/renderer/src/modules/projects/mock";
import { clearMemoryActions } from "../src/renderer/src/lib/memoryRevertModel";
import type { ProjectMemoryView } from "../src/shared/ipc";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!(globalThis as { CSS?: unknown }).CSS) (globalThis as { CSS?: unknown }).CSS = { escape: (s: string) => s };
Element.prototype.scrollIntoView ??= function () {};
let host: HTMLDivElement;
let root: Root;
let memory: ProjectMemoryView | null = null;
let real: ReturnType<typeof memoryApi> & Record<string, any>;

// The page asks to be reread (onChanged); each test rereads where it matters (an act of its own, never inside another).
let rereads = 0;
let createdVersions = false;
let historyOn = true;
const view = () => h(ProjectMemoryPage, { hostId: "local", projectId: "desktop", memory, editable: true, history: historyOn, createdVersions, onChanged: () => { rereads++; } });
// A copy, as IPC hands the page a fresh object each time (the mock may hand back the same one).
const reload = async () => { memory = structuredClone(await fx.api.projectMemory("desktop")); await act(async () => root.render(view())); };
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const q = <T extends HTMLElement = HTMLElement>(sel: string, within: ParentNode = host) => within.querySelector<T>(sel);
const click = async (el: Element | null) => { expect(el).not.toBeNull(); await act(async () => (el as HTMLElement).click()); await flush(); };
const FILE = "feedback-test-slot.md";
const row = () => q(`[data-memory-file="${FILE}"]`)!;
const receipt = (status: string, item: string) => ({ ok: true, receipt: { status, items: [{ id: "x", file: FILE, status: item, reason: null }], indexUpdated: status === "applied", notificationsQueued: 0 } });

beforeEach(async () => {
  history.replaceState(null, "", "/?revertInbox");
  real = memoryApi({ v2: true }) as never;
  fx.api = { ...real, projectMemoryVersionAction: vi.fn(real.projectMemoryVersionAction), projectMemoryFile: vi.fn(real.projectMemoryFile) };
  fx.toast.mockClear();
  fx.offerUndo.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await reload();
  await flush();
});
afterEach(() => { act(() => root.unmount()); host.remove(); clearMemoryActions(); historyOn = true; });

/** Opens the memory's row, its 版本记录, and its snapshot under 待处理的回退. */
const openEverywhere = async () => {
  await click(q("button[aria-expanded]", row()));
  await click(q("[data-memory-versions-toggle]", row()));
  await click(q(`[data-pending-rewind-file="${FILE}"] [data-pending-rewind-view]`));
  expect(q("[data-md]", row())).not.toBeNull();
  expect(q(`[data-pending-rewind-file="${FILE}"] [data-pending-rewind-text]`)).not.toBeNull();
};
const forgetInRow = async () => {
  await click(q(`[data-memory-versions="${FILE}"] [data-memory-version-forget]`, row()));
  await click(q(`[data-memory-versions="${FILE}"] [data-memory-version-forget-confirm]`, row()));
};

describe("a forget whose result is not settled (from the memory's own 版本记录)", () => {
  for (const [name, answer] of [
    ["pending", () => Promise.resolve(receipt("pending", "pending"))],
    ["an unknown status", () => Promise.resolve(receipt("Future_Code-2", "applied"))],
    ["no answer", () => Promise.reject(new Error("socket hang up"))],
  ] as const) {
    it(`${name}: the text is hidden (not 已永久忘记), 重试 waits on the page with the same actionId and settles it`, async () => {
      await openEverywhere();
      fx.api.projectMemoryVersionAction.mockImplementationOnce(answer);
      await forgetInRow();
      const snapshot = q(`[data-pending-rewind-file="${FILE}"]`)!;
      expect(q("[data-pending-rewind-hidden]", snapshot)?.textContent).toBe("memoryRevert.hiddenPending");
      expect(host.textContent).not.toContain("memoryRevert.forgottenHere");
      expect(q("[data-memory-hidden]", row())).not.toBeNull();
      expect(q("[data-md]", row())).toBeNull();
      // The page keeps it, with 重试 (the row may go; the request stays).
      const entry = q("[data-memory-action]")!;
      expect(entry.getAttribute("data-memory-action-state")).toBe("unsettled");
      const first = fx.api.projectMemoryVersionAction.mock.calls.at(-1)!;
      // 重试 sends the same request; cutex (the mock) now forgets it for good.
      await click(q("[data-memory-action-retry]"));
      expect(fx.api.projectMemoryVersionAction.mock.calls.at(-1)).toEqual(first);
      expect(q("[data-memory-action]")).toBeNull();
      expect(q("[data-pending-rewind-forgotten]")?.textContent).toBe("memoryRevert.forgottenHere");
    });
  }

  it("a retry that fails brings the text back, and the failure stays on the page with its reason", async () => {
    await openEverywhere();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve(receipt("pending", "pending")));
    await forgetInRow();
    expect(q("[data-md]", row())).toBeNull();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve({ ok: true, receipt: { status: "failed", items: [{ id: "x", file: FILE, status: "conflict", reason: "memory_conflict" }], indexUpdated: true, notificationsQueued: 0 } }));
    await click(q("[data-memory-action-retry]"));
    expect(q("[data-memory-action]")?.getAttribute("data-memory-action-state")).toBe("failed");
    expect(q("[data-memory-action]")?.textContent).toContain("memoryRevert.error.memory_conflict");
    expect(q("[data-memory-hidden]", row())).toBeNull();
    expect(q("[data-md]", row())).not.toBeNull();
    expect(q(`[data-pending-rewind-file="${FILE}"] [data-pending-rewind-text]`)).not.toBeNull();
    await click(q("[data-memory-action-dismiss]"));
    expect(q("[data-memory-action]")).toBeNull();
  });
});

describe("reads on their way when a forget lands", () => {
  it("the row's text: a read started before the forget never fills it back, before or after the page rereads", async () => {
    await click(q("button[aria-expanded]", row()));
    // The next read of the file is held; collapse and reopen to start it.
    let land!: (v: unknown) => void;
    fx.api.projectMemoryFile.mockImplementationOnce(() => new Promise((r) => { land = r; }));
    await click(q("[data-memory-versions-toggle]", row()));
    await click(q(`[data-memory-versions="${FILE}"] [data-memory-version-undo]`, row()));
    // The undo made the row read again (held). Now forget it from the project's 改动记录 (applied).
    const content = (await real.projectMemoryFile("desktop", FILE)).content;
    await click(q("[data-memory-history] > button"));
    const head = q(`[data-memory-history] [data-memory-version-forget]`)!;
    expect(head.closest("[data-memory-version]")!.textContent).toContain(FILE);
    await click(head);
    // The page has not reread yet (the row is still there) when the old read lands.
    const asked = rereads;
    await click(q(`[data-memory-history] [data-memory-version-forget-confirm]`));
    expect(rereads).toBeGreaterThan(asked);
    await act(async () => land({ file: FILE, content: "old text that was forgotten", revision: "r-old" }));
    await flush();
    // Never the old text (a fresh read may say the memory is gone until the page drops the row).
    expect(row()?.textContent ?? "").not.toContain("old text that was forgotten");
    await reload();
    await flush();
    expect(host.textContent).not.toContain("old text that was forgotten");
    expect(host.textContent).not.toContain(content.slice(-40));
  });

  it("the search cache: a body read on its way when a forget is unsettled is not cached (the memory stays listed)", async () => {
    const held: ((v: unknown) => void)[] = [];
    fx.api.projectMemoryFile.mockImplementation((p: string, f: string) => (f === FILE ? new Promise((r) => held.push(r)) : real.projectMemoryFile(p, f)));
    const search = q<HTMLInputElement>("[data-memory-search]")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "zebra-only-in-body"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    await flush();
    expect(held.length).toBe(1);
    // An unsettled forget of that memory (from the project's 改动记录).
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve(receipt("pending", "pending")));
    await click(q("[data-memory-history] > button"));
    const forget = [...host.querySelectorAll("[data-memory-history] [data-memory-version]")].find((li) => li.textContent!.includes(FILE) && li.querySelector("[data-memory-version-forget]"))!;
    await click(q("[data-memory-version-forget]", forget));
    await click(q("[data-memory-version-forget-confirm]", forget));
    await act(async () => held[0]!({ file: FILE, content: "---\nname: x\n---\nzebra-only-in-body\n", revision: "r" }));
    await flush();
    // Its text was not cached: the search does not find it by that text.
    expect([...host.querySelectorAll("[data-memory-file]")].map((e) => e.getAttribute("data-memory-file"))).not.toContain(FILE);
    expect(q("[data-memory-action]")?.getAttribute("data-memory-action-state")).toBe("unsettled");
  });
});

describe("the toast's 撤销 with no settled result", () => {
  it("a delete's 撤销 that comes back pending waits on the page with 重试 after the row is gone", async () => {
    await click(q("button[aria-expanded]", row()));
    await click(q("[data-testid=memory-delete]", row()));
    expect(fx.offerUndo).toHaveBeenCalledTimes(1);
    await reload();
    expect(row()).toBeNull();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve(receipt("pending", "pending")));
    const undo = fx.offerUndo.mock.calls[0]![1] as () => Promise<void>;
    await act(async () => { await undo(); });
    await flush();
    expect(fx.toast).toHaveBeenLastCalledWith("memoryRevert.unsettled.toast");
    const sent = fx.api.projectMemoryVersionAction.mock.calls.at(-1)!;
    expect(sent[2]).toBe("undo");
    await click(q("[data-memory-action-retry]"));
    expect(fx.api.projectMemoryVersionAction.mock.calls.at(-1)).toEqual(sent);
    expect(q("[data-memory-action]")).toBeNull();
    expect(fx.toast.mock.calls.at(-1)![0]).toContain("memoryRevert.undone");
    await reload();
    await flush();
    expect(row()).not.toBeNull();
  });

  it("memory-created-version-v1: a delete binds its reported version without reading the head; none reported, no 撤销", async () => {
    createdVersions = true;
    try {
      await reload();
      const versions = vi.spyOn(fx.api, "projectMemoryVersions");
      await click(q("button[aria-expanded]", row()));
      versions.mockClear();
      const del = vi.spyOn(fx.api, "projectMemoryDelete");
      await click(q("[data-testid=memory-delete]", row()));
      const created = (await del.mock.results[0]!.value).createdVersionId;
      expect(created).toBeTruthy();
      expect(versions).not.toHaveBeenCalled();
      expect(fx.offerUndo).toHaveBeenCalledTimes(1);
      await act(async () => { await (fx.offerUndo.mock.calls[0]![1] as () => Promise<void>)(); });
      expect(fx.api.projectMemoryVersionAction.mock.calls.at(-1)!.slice(0, 3)).toEqual(["desktop", created, "undo"]);
      // A delete that reports no version: no 撤销, nothing inferred.
      fx.offerUndo.mockClear();
      await reload();
      if (q("button[aria-expanded]", row())!.getAttribute("aria-expanded") !== "true") await click(q("button[aria-expanded]", row()));
      del.mockImplementationOnce(async (...a: unknown[]) => { const r = await real.projectMemoryDelete(...(a as [string, string, string])); const { createdVersionId: _c, ...rest } = r as never as Record<string, unknown>; void _c; return rest; });
      versions.mockClear();
      await click(q("[data-testid=memory-delete]", row()));
      expect(fx.offerUndo).not.toHaveBeenCalled();
      expect(fx.toast.mock.calls.at(-1)![0]).toContain("memoryRevert.deletedNoUndo");
      expect(versions).not.toHaveBeenCalled();
    } finally {
      createdVersions = false;
    }
  });

  it("a kept 重试 stays reachable while the memory can't be read (cutex unreachable), and works once it can", async () => {
    await openEverywhere();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("connection refused")));
    await forgetInRow();
    memory = null;
    await act(async () => root.render(view()));
    expect(host.textContent).toContain("projects.unavailable");
    expect(q("[data-memory-action]")?.getAttribute("data-memory-action-state")).toBe("unsettled");
    await click(q("[data-memory-action-retry]"));
    expect(q("[data-memory-action]")).toBeNull();
  });
});

// Review of 94267e596: the first send of a request kept as not settled may have run, so a 重试 refused before cutex looks
// up its actionId proves nothing; a settled undo refreshes what the page shows; each request holds its own hide; the
// panel is the owner's, with memory-revert-v1.
describe("a 重试 that cutex could not check (review 94267e596 #1)", () => {
  const lostForget = async () => {
    await openEverywhere();
    // The first send forgets it (the mock, as cutex) and its answer is lost.
    fx.api.projectMemoryVersionAction.mockImplementationOnce(async (...a: [string, string, "undo" | "forget", string]) => { await real.projectMemoryVersionAction!(...a); throw new Error("socket hang up"); });
    await forgetInRow();
    expect(q("[data-memory-hidden]", row())).not.toBeNull();
    return fx.api.projectMemoryVersionAction.mock.calls.at(-1)!;
  };
  const refuse = (code: string) => fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve({ ok: false, code, message: code }));
  const stillUnsettled = (says: string) => {
    const entry = q("[data-memory-action]")!;
    expect(entry.getAttribute("data-memory-action-state")).toBe("unsettled");
    expect(entry.textContent).toContain(says);
    expect(q("[data-memory-action-retry]", entry)).not.toBeNull();
    expect(q("[data-memory-action-dismiss]")).toBeNull();
    expect(q("[data-memory-hidden]", row())).not.toBeNull();
    expect(q("[data-pending-rewind-hidden]")).not.toBeNull();
    expect(host.textContent).not.toContain("memoryRevert.outcome.failed");
  };

  it("the rewind's write protection, cutex's history unavailable or an unknown code: still not settled, hidden, 重试 with why; lifted, the same request reads back its result", async () => {
    const first = await lostForget();
    refuse("memory_rewind_busy");
    await click(q("[data-memory-action-retry]"));
    stillUnsettled("memoryRevert.outcome.checkBlockedRewind");
    refuse("memory_history_unavailable");
    await click(q("[data-memory-action-retry]"));
    stillUnsettled("memoryRevert.outcome.checkBlocked ");
    refuse("Future_Code-2");
    await click(q("[data-memory-action-retry]"));
    stillUnsettled("Future_Code-2");
    // The protection lifted: the same request, and cutex answers with what the first send did.
    await click(q("[data-memory-action-retry]"));
    expect(fx.api.projectMemoryVersionAction.mock.calls.at(-1)).toEqual(first);
    expect(q("[data-memory-action]")).toBeNull();
    expect(q("[data-pending-rewind-forgotten]")?.textContent).toBe("memoryRevert.forgottenHere");
    expect(fx.toast).toHaveBeenLastCalledWith(expect.stringContaining("memoryRevert.forgotten"));
  });

  it("a refusal cutex gives only after finding no stored result settles it as failed, and the first send's own refusal still does", async () => {
    await openEverywhere();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    await forgetInRow();
    refuse("memory_conflict");
    await click(q("[data-memory-action-retry]"));
    expect(q("[data-memory-action]")?.getAttribute("data-memory-action-state")).toBe("failed");
    expect(q("[data-md]", row())).not.toBeNull();
    await click(q("[data-memory-action-dismiss]"));
    // A first send refused by the write protection: nothing ran, it is said in the list (no 重试).
    refuse("memory_rewind_busy");
    await forgetInRow();
    expect(q("[data-memory-action]")).toBeNull();
    expect(q(`[data-memory-versions="${FILE}"] [data-memory-action-note="error"]`, row())?.textContent).toContain("memoryRevert.error.memory_rewind_busy");
    expect(q("[data-md]", row())).not.toBeNull();
  });
});

describe("a settled 重试 of an undo refreshes the page (review 94267e596 #2)", () => {
  it("the text, the memory's 版本记录 and the project's 改动记录 show the new version without collapsing; no 结果尚未确认 is left", async () => {
    // A later write of the owner's, so undoing it brings back different text.
    const cur = await real.projectMemoryFile("desktop", FILE);
    expect((await real.projectMemoryWrite("desktop", FILE, `${cur.content.trimEnd()}

later line
`, cur.revision ?? null, true)).ok).toBe(true);
    await reload();
    await flush();
    await openEverywhere();
    await click(q("[data-memory-history] > button[aria-expanded]"));
    const rowList = () => q(`[data-memory-versions="${FILE}"]`, row())!;
    const projectList = () => q('[data-memory-history] [data-memory-versions="project"]')!;
    // This memory's current version (the project's list has every memory's).
    const head = (list: Element) => [...list.querySelectorAll("[data-memory-version]")].find((li) => li.querySelector("[data-memory-version-current]") && (list === rowList() || li.textContent!.includes(FILE)))?.getAttribute("data-memory-version");
    const before = { text: q("[data-md]", row())!.textContent, head: head(rowList()) };
    expect(head(projectList())).toBe(before.head);
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    await click(q("[data-memory-version-undo]", rowList()));
    expect(q("[data-memory-action-note]", rowList())?.textContent).toBe("memoryRevert.unsettled.listToast");
    const reads = fx.api.projectMemoryFile.mock.calls.length;
    await click(q("[data-memory-action-retry]"));
    const r = await fx.api.projectMemoryVersionAction.mock.results.at(-1)!.value;
    expect(r.ok).toBe(true);
    const made = r.receipt.items[0].createdVersionId as string;
    expect(made).toBeTruthy();
    await flush();
    // Still open, reread: the new text, the new version current in both lists.
    expect(fx.api.projectMemoryFile.mock.calls.length).toBeGreaterThan(reads);
    expect(before.text).toContain("later line");
    expect(q("[data-md]", row())!.textContent).not.toContain("later line");
    expect(head(rowList())).toBe(made);
    expect(head(projectList())).toBe(made);
    expect(q("[data-memory-action-note]", rowList())).toBeNull();
    expect(host.textContent).not.toContain("memoryRevert.unsettled.listToast");
  });

  it("a 重试 that fails leaves no 结果尚未确认 in the list it started from", async () => {
    await openEverywhere();
    const rowList = () => q(`[data-memory-versions="${FILE}"]`, row())!;
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    await click(q("[data-memory-version-undo]", rowList()));
    refuse("memory_conflict");
    await click(q("[data-memory-action-retry]"));
    expect(q("[data-memory-action]")?.getAttribute("data-memory-action-state")).toBe("failed");
    expect(host.textContent).not.toContain("memoryRevert.unsettled.listToast");
  });

  function refuse(code: string) { fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.resolve({ ok: false, code, message: code })); }
});

describe("each request holds its own hide (review 94267e596 #3)", () => {
  it("while a forget is not settled both lists send nothing new for that memory and say why; another memory is not held", async () => {
    await openEverywhere();
    await click(q("[data-memory-history] > button[aria-expanded]"));
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    await forgetInRow();
    const sent = fx.api.projectMemoryVersionAction.mock.calls.length;
    const projectList = q('[data-memory-history] [data-memory-versions="project"]')!;
    const mine = [...projectList.querySelectorAll(`[data-memory-version]`)].filter((li) => li.textContent?.includes(FILE));
    const other = [...projectList.querySelectorAll(`[data-memory-version]`)].find((li) => !li.textContent?.includes(FILE) && li.querySelector("[data-memory-version-forget]"));
    expect(mine.length).toBeGreaterThan(0);
    for (const li of [...mine, ...row().querySelectorAll("[data-memory-version]")]) {
      for (const b of li.querySelectorAll<HTMLElement>("[data-memory-version-forget], [data-memory-version-undo]")) {
        expect(b.getAttribute("aria-disabled")).toBe("true");
        expect(b.getAttribute("data-disabled-reason")).toBe("memoryRevert.pendingSameMemory");
        await click(b);
      }
    }
    expect(fx.api.projectMemoryVersionAction.mock.calls.length).toBe(sent);
    expect(q("[data-memory-hidden]", row())).not.toBeNull();
    // Another memory's 永久忘记 is not held by it.
    if (other) expect(other.querySelector("[data-memory-version-forget]")?.getAttribute("aria-disabled")).not.toBe("true");
  });
});

describe("the panel is the owner's, with memory-revert-v1 (review 94267e596 #4)", () => {
  it("without them nothing is shown or sent; back with them, 重试 is there again (and while the memory can't be read)", async () => {
    await openEverywhere();
    fx.api.projectMemoryVersionAction.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    await forgetInRow();
    expect(q("[data-memory-action-retry]")).not.toBeNull();
    historyOn = false;
    await act(async () => root.render(view()));
    expect(q("[data-memory-actions]")).toBeNull();
    memory = null;
    await act(async () => root.render(view()));
    expect(q("[data-memory-actions]")).toBeNull();
    historyOn = true;
    await act(async () => root.render(view()));
    const sent = fx.api.projectMemoryVersionAction.mock.calls.length;
    await click(q("[data-memory-action-retry]"));
    expect(fx.api.projectMemoryVersionAction.mock.calls.length).toBe(sent + 1);
  });
});
