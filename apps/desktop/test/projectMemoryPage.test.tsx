// @vitest-environment jsdom
// 项目 → 记忆 on cutex project-memory-index-v2 (components/projectMemory/MemoryPage, owner 2026-12-01): the four kinds as groups,
// the area filter (several at once, 未加标签), search over names, descriptions and text, 需要处理 with cutex's checks
// (a click opens that memory), the editor's 区域 / 复查日期 written under `metadata:`, and MEMORY.md never written (it is
// generated). Against the projects module's mock (v2 store).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ api: null as any }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: any) => unknown) => select({ hosts: { active: "local" } }), hostApi: () => fx.api }));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: ({ text }: { text: string }) => h("pre", { "data-md": "" }, text) }));
import { ProjectMemoryPage } from "../src/renderer/src/components/projectMemory/MemoryPage";
import { memoryApi } from "../src/renderer/src/modules/projects/mock";
import type { ProjectMemoryView } from "../src/shared/ipc";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!(globalThis as { CSS?: unknown }).CSS) (globalThis as { CSS?: unknown }).CSS = { escape: (s: string) => s };
Element.prototype.scrollIntoView ??= function () {};
let host: HTMLDivElement;
let root: Root;
let memory: ProjectMemoryView | null = null;

const view = () => h(ProjectMemoryPage, { hostId: "local", projectId: "desktop", memory, editable: true, onChanged: () => void reload() });
const reload = async () => { memory = await fx.api.projectMemory("desktop"); await act(async () => root.render(view())); };
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const q = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const files = () => [...host.querySelectorAll("[data-memory-file]")].map((e) => e.getAttribute("data-memory-file"));
const click = async (el: Element | null) => { expect(el).not.toBeNull(); await act(async () => (el as HTMLElement).click()); await flush(); };
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
  await flush();
};

beforeEach(async () => {
  const real = memoryApi({ v2: true });
  fx.api = { ...real, projectMemoryWrite: vi.fn(real.projectMemoryWrite), projectMemoryFile: vi.fn(real.projectMemoryFile) };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await reload();
  await flush();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("记忆页 (project-memory-index-v2)", () => {
  it("keeps failed reads out of Markdown and lets the owner retry", async () => {
    fx.api.projectMemoryFile.mockRejectedValueOnce(new Error("memory_not_found: [private](https://example.invalid)"));
    const row = '[data-memory-file="feedback-test-slot.md"]';
    await click(q(row + " button"));
    expect(q(row + " [role=alert]")?.textContent).toContain("projects.memoryGone");
    expect(q(row + " [data-md]")).toBeNull();
    expect(host.innerHTML).not.toContain("example.invalid");
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const read = fx.api.projectMemoryFile.getMockImplementation();
    fx.api.projectMemoryFile.mockImplementationOnce(async (...args: unknown[]) => {
      await pending;
      return read(...args);
    });
    await click(q(row + " [data-error-retry]"));
    expect(q(row + " [role=alert]")).toBeNull();
    expect(q(row + " [data-md]")).toBeNull();
    await act(async () => finish());
    await flush();
    expect(q(row + " [role=alert]")).toBeNull();
    expect(q(row + " [data-md]")).not.toBeNull();
  });

  it("groups by kind in order, with tags, dates and the generated index", () => {
    expect([...host.querySelectorAll("[data-memory-group]")].map((g) => g.getAttribute("data-memory-group"))).toEqual(["user", "feedback", "project", "reference", "other"]);
    const row = q('[data-memory-file="project-browser-identity-simplify.md"]')!;
    expect([...row.querySelectorAll("[data-memory-area]")].map((a) => a.textContent)).toEqual(["浏览器", "个人助理"]);
    expect(row.querySelector("[data-memory-created]")).not.toBeNull();
    expect(q("[data-memory-index-generated]")!.textContent).toContain("projects.memoryPage.generated");
  });

  it("filters by several areas (any) and by 未加标签; the counts come from all entries", async () => {
    expect(q('[data-memory-area-filter="infra"]')!.textContent).toContain("3");
    await click(q('[data-memory-area-filter="browser"]'));
    expect(files()).toEqual(["project-browser-identity-simplify.md"]);
    await click(q('[data-memory-area-filter="testing"]'));
    expect(files().sort()).toEqual(["feedback-test-slot.md", "project-browser-identity-simplify.md"]);
    await click(q('[data-memory-area-filter="browser"]'));
    await click(q('[data-memory-area-filter="testing"]'));
    await click(q('[data-memory-area-filter="none"]'));
    expect(files()).toContain("user-owner-preferences.md");
    expect(files()).not.toContain("feedback-test-slot.md");
  });

  it("searches names and descriptions at once, and the text after reading it", async () => {
    await type(q<HTMLInputElement>("[data-memory-search]")!, "构建 VM");
    expect(files()).toEqual(["reference-windows-builder-vm.md"]);
    // 「平时关机」 is only in that memory's text.
    await type(q<HTMLInputElement>("[data-memory-search]")!, "平时关机");
    await flush();
    expect(files()).toEqual(["reference-windows-builder-vm.md"]);
    expect(fx.api.projectMemoryFile).toHaveBeenCalled();
    await type(q<HTMLInputElement>("[data-memory-search]")!, "没有这个词");
    expect(q("[data-memory-no-match]")).not.toBeNull();
  });

  it("需要处理 lists the index's and each memory's checks; a click clears a hiding filter and opens that memory", async () => {
    expect(q("[data-memory-index-check]")!.getAttribute("data-memory-index-check")).toBe("index_lines_near_limit");
    const jumps = [...host.querySelectorAll("[data-memory-jump]")].map((b) => b.getAttribute("data-memory-jump"));
    expect(jumps.sort()).toEqual(["broken-paste.md", "project-relay-sandbox.md", "project-secondary-releases.md", "reference-h-archive.md", "reference-windows-builder-vm.md", "scratch-notes.md"]);
    expect(q('[data-memory-jump="scratch-notes.md"]')!.textContent).toContain("missing_description");
    await click(q('[data-memory-area-filter="browser"]'));
    expect(files()).not.toContain("reference-h-archive.md");
    await click(q('[data-memory-jump="reference-h-archive.md"]'));
    const row = q('[data-memory-file="reference-h-archive.md"]')!;
    expect(row.querySelector("[aria-expanded]")!.getAttribute("aria-expanded")).toBe("true");
    expect(row.querySelector("[data-memory-row-checks]")!.textContent).toContain("missing_local_path");
    // 只看需要处理的
    await click(q("[data-memory-needs-only]"));
    expect(files()).not.toContain("user-owner-preferences.md");
  });

  it("the editor writes 区域 and 复查日期 under metadata and never writes MEMORY.md", async () => {
    await click(q('[data-memory-file="feedback-test-slot.md"] button'));
    await click(q('[data-memory-file="feedback-test-slot.md"] [data-testid="memory-edit"]'));
    expect(q('[data-memory-area-pick="testing"]')!.getAttribute("aria-pressed")).toBe("true");
    await click(q('[data-memory-area-pick="release"]'));
    await type(q<HTMLInputElement>('input[type="date"]')!, "2027-03-01");
    await click(q('[data-testid="memory-save"]'));
    const writes = fx.api.projectMemoryWrite.mock.calls;
    expect(writes.map((c: unknown[]) => c[1])).toEqual(["feedback-test-slot.md"]);
    expect(writes[0][2]).toContain("metadata:\n  type: feedback\n  areas: testing, release\n  review: 2027-03-01\n");
    const after = (memory!.entries.find((e) => e.file === "feedback-test-slot.md"))!;
    expect(after.areas).toEqual(["testing", "release"]);
    expect(memory!.index).toContain("#testing #release");
  });

  it("an area not in the list stays removable; a fourth tag can't be picked", async () => {
    await click(q('[data-memory-file="project-secondary-releases.md"] button'));
    await click(q('[data-memory-file="project-secondary-releases.md"] [data-testid="memory-edit"]'));
    expect(q('[data-memory-area-unknown="secondary"]')).not.toBeNull();
    await click(q('[data-memory-area-pick="browser"]'));
    expect(q<HTMLButtonElement>('[data-memory-area-pick="testing"]')!.disabled).toBe(true);
    await click(q('[data-memory-area-unknown="secondary"]'));
    expect(q<HTMLButtonElement>('[data-memory-area-pick="testing"]')!.disabled).toBe(false);
  });
});
