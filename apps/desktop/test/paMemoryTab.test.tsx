// @vitest-environment jsdom
// 个人助理 › 记忆 (owner 2026-12-31: 「看不到 PA 的记忆」): the former 笔记 tab shows the assistant's own memory (cutex
// `pa_memory`) and the memory of its hidden home project `<id>-home` through the shared project memory card, on the
// assistant's host. With personal-assistants-notes-delete-v1 an entry is deleted at the revision shown: it leaves the
// list at once and is sent only when the 撤销 toast goes; 撤销 sends nothing; a refusal shows it again.
import { act, createElement as h, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  notes: [] as { key: string; revision: number; content: string; sourceRef: string }[],
  paNotes: vi.fn(),
  paNoteDelete: vi.fn(),
  undo: null as null | { text: string; commit(): unknown; cancelled?(): void },
  toasts: [] as string[],
  memoryProps: [] as { hostId: string; projectId: string; target: string | null; title: unknown }[],
  // One function, as useI18n gives (the list reads again when `t` changes).
  t: (k: string, v?: Record<string, unknown>) => (v ? `${k} ${JSON.stringify(v)}` : k),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: fx.t }) }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ paNotes: fx.paNotes, paNoteDelete: fx.paNoteDelete }) }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ deferWithUndo: (text: string, commit: () => unknown, cancelled?: () => void) => { fx.undo = { text, commit, cancelled }; } }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: (text: string) => fx.toasts.push(text) }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({ usePaTick: () => 0, paErrorText: (e: unknown) => (e instanceof Error ? e.message : String(e)) }));
vi.mock("../src/renderer/src/components/projectMemory/ProjectMemorySection", async () => {
  const { TargetHostContext } = await import("../src/renderer/src/lib/targetHost");
  return {
    ProjectMemorySection: (p: { hostId: string; projectId: string; title: unknown }) => {
      fx.memoryProps.push({ hostId: p.hostId, projectId: p.projectId, target: useContext(TargetHostContext), title: p.title });
      return h("div", { "data-card": "home-memory" });
    },
  };
});

import { NotesList } from "../src/renderer/src/modules/personal-assistants/NotesList";
import { MemoryTab } from "../src/renderer/src/modules/personal-assistants/MemoryTab";
import { PA_NOTES_DELETE_FEATURE, paNoteDeleteBody } from "../src/shared/personalAssistants";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, box: HTMLDivElement;
beforeEach(() => {
  fx.notes = [
    { key: "owner.tone", revision: 3, content: "Short replies", sourceRef: "chat" },
    { key: "travel", revision: 1, content: "Canberra", sourceRef: "" },
  ];
  fx.paNotes.mockReset().mockImplementation(async () => ({ items: structuredClone(fx.notes), nextCursor: null }));
  fx.paNoteDelete.mockReset().mockImplementation(async (_id: string, input: { key: string }) => { fx.notes = fx.notes.filter((n) => n.key !== input.key); return { key: input.key, revision: 3, deleted: true }; });
  fx.undo = null; fx.toasts = []; fx.memoryProps = [];
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const keys = () => [...box.querySelectorAll("[data-pa-note]")].map((n) => n.getAttribute("data-pa-note"));
const del = (key: string) => box.querySelector<HTMLButtonElement>(`[data-pa-note="${key}"] button[aria-label^="personal-assistants.notes.delete"]`);

describe("个人助理 › 记忆", () => {
  it("lists the own memory read only without the capability", async () => {
    await act(async () => root.render(h(NotesList, { hostId: "local", assistantId: "pa-1" })));
    await settle();
    expect(keys()).toEqual(["owner.tone", "travel"]);
    expect(del("travel")).toBeNull();
    expect(box.textContent).toContain("personal-assistants.notes.hint");
  });

  it("deletes one entry at the revision shown, sent when the undo toast goes", async () => {
    await act(async () => root.render(h(NotesList, { hostId: "local", assistantId: "pa-1", deletable: true })));
    await settle();
    expect(box.textContent).toContain("personal-assistants.notes.hintDelete");
    await act(async () => del("owner.tone")!.click());
    expect(keys()).toEqual(["travel"]);
    expect(fx.paNoteDelete).not.toHaveBeenCalled();
    expect(fx.undo!.text).toContain("owner.tone");
    await act(async () => { await fx.undo!.commit(); });
    expect(fx.paNoteDelete).toHaveBeenCalledTimes(1);
    const [id, input] = fx.paNoteDelete.mock.calls[0]!;
    expect(id).toBe("pa-1");
    expect(input).toMatchObject({ key: "owner.tone", expectedRevision: 3 });
    expect(paNoteDeleteBody(input)).toEqual(input);
    expect(keys()).toEqual(["travel"]);
  });

  it("撤销 sends nothing and shows the entry again", async () => {
    await act(async () => root.render(h(NotesList, { hostId: "local", assistantId: "pa-1", deletable: true })));
    await settle();
    await act(async () => del("travel")!.click());
    expect(keys()).toEqual(["owner.tone"]);
    act(() => fx.undo!.cancelled!());
    expect(keys()).toEqual(["owner.tone", "travel"]);
    expect(fx.paNoteDelete).not.toHaveBeenCalled();
  });

  it("a refused delete says so and reads the list again", async () => {
    fx.paNoteDelete.mockImplementation(async () => { throw new Error("revision_conflict"); });
    await act(async () => root.render(h(NotesList, { hostId: "local", assistantId: "pa-1", deletable: true })));
    await settle();
    await act(async () => del("travel")!.click());
    await act(async () => { await fx.undo!.commit(); });
    await settle();
    expect(fx.toasts.join("\n")).toContain("personal-assistants.notes.deleteFailed");
    expect(fx.toasts.join("\n")).toContain("revision_conflict");
    expect(keys()).toEqual(["owner.tone", "travel"]);
    expect(fx.paNotes).toHaveBeenCalledTimes(2);
  });

  it("an entry being deleted stays hidden when the tab is opened again or in another pane, and leaves every pane once cutex answers", async () => {
    const list = (assistantId: string) => h(NotesList, { hostId: "local", assistantId, deletable: true });
    await act(async () => root.render(list("pa-1")));
    await settle();
    await act(async () => del("travel")!.click());
    act(() => root.unmount());
    root = createRoot(box);
    const other = document.body.appendChild(document.createElement("div"));
    const second = createRoot(other);
    await act(async () => { root.render(list("pa-1")); second.render(h("div", null, list("pa-1"), list("pa-2"))); });
    await settle();
    expect(keys()).toEqual(["owner.tone"]);
    const inOther = () => [...other.querySelectorAll("[data-pa-note]")].map((n) => n.getAttribute("data-pa-note"));
    // pa-2 (same keys here) is another assistant: nothing of it is hidden.
    expect(inOther()).toEqual(["owner.tone", "owner.tone", "travel"]);
    await act(async () => { await fx.undo!.commit(); });
    expect(fx.paNoteDelete).toHaveBeenCalledTimes(1);
    expect(keys()).toEqual(["owner.tone"]);
    expect(inOther()).toEqual(["owner.tone", "owner.tone", "travel"]);
    act(() => second.unmount());
    other.remove();
  });

  it("the refusals of a delete read as sentences; an unknown code stays visible", async () => {
    const real = await vi.importActual<typeof import("../src/renderer/src/modules/personal-assistants/paHooks")>("../src/renderer/src/modules/personal-assistants/paHooks");
    const t = (k: string) => k;
    const refusal = (code: string) => Object.assign(new Error(`${code}: ${code}`), { code });
    expect(real.paCodeText("revision_conflict", t as never)).toBe("personal-assistants.error.revisionConflict");
    expect(real.paCodeText("note_not_found", t as never)).toBe("personal-assistants.error.noteNotFound");
    expect(real.paErrorText(refusal("note_not_found"), t as never)).toBe("personal-assistants.error.noteNotFound");
    expect(real.paCodeText("memory_weird", t as never)).toBeNull();
  });

  it("offline: the delete button is disabled", async () => {
    await act(async () => root.render(h(NotesList, { hostId: "local", assistantId: "pa-1", deletable: true, readOnly: true })));
    await settle();
    expect(del("travel")!.getAttribute("aria-disabled") === "true" || del("travel")!.disabled).toBe(true);
  });

  it("the tab shows the own memory and the home project memory on the assistant's host", async () => {
    const assistant = { id: "pa-1", coordinationProjectId: "pa-1-home" } as never;
    const host = { hostId: "remote", online: true, featureSet: new Set([PA_NOTES_DELETE_FEATURE]) } as never;
    await act(async () => root.render(h(MemoryTab, { hostId: "remote", assistant, host, readOnly: false })));
    await settle();
    expect(box.querySelector("[data-pa-notes]")).not.toBeNull();
    expect(del("travel")).not.toBeNull();
    expect(box.querySelector('[data-pa-home-memory="pa-1-home"] [data-card="home-memory"]')).not.toBeNull();
    expect(fx.memoryProps.at(-1)).toMatchObject({ hostId: "remote", projectId: "pa-1-home", target: "remote", title: "personal-assistants.memory.home" });
  });
});
