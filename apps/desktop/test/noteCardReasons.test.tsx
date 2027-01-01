// @vitest-environment jsdom
// UI audit P1-12 (docs/ui/button.md rule 2): a note's 预览来源 / 跳到来源 / 引用到输入框 that cannot act say why on the
// button (ReasonButton) instead of a silent grey (a disabled button gets no hover, so its old `title` was never read).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ status: "reverted" as string, open: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/store", () => {
  const state = { selectedId: null };
  return { agentHost: () => "local", viewOf: () => undefined, useApp: Object.assign((sel: (s: unknown) => unknown) => sel(state), { getState: () => state }) };
});
vi.mock("../src/renderer/src/modules/notes/store", () => ({ useNoteDrafts: (sel: (s: unknown) => unknown) => sel({ drafts: {} }), useHostSidebar: () => null, notesCache: {}, setNoteDraft: () => {} }));
vi.mock("../src/renderer/src/modules/notes/model", async (orig) => ({ ...(await orig<object>()), anchorStatus: () => fx.status }));
vi.mock("../src/renderer/src/modules/notes/actions", () => ({ openNoteSource: fx.open }));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: ({ text }: { text: string }) => h("p", null, text) }));

const { NoteCard } = await import("../src/renderer/src/modules/notes/NoteCard");
const note = { id: "n1", text: "Check the CI", scope: { kind: "session", id: "cutex.kai" }, anchor: { sessionId: "cutex.kai", turnId: "t-9" }, pins: [], createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z" } as never;
let div: HTMLDivElement; let root: Root;
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; fx.open.mockReset(); div = document.body.appendChild(document.createElement("div")); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });
const byText = (key: string) => [...div.querySelectorAll("button")].find((b) => b.textContent?.includes(key))!;

it("an undone source turn: 预览 / 跳到来源 say so and open nothing; 引用 without a target says how", async () => {
  fx.status = "reverted";
  await act(async () => root.render(h(NoteCard, { hostId: "local", note })));
  for (const key of ["notes.peekSource", "notes.source"]) {
    const b = byText(key);
    expect(b.getAttribute("data-disabled-reason")).toBe("notes.reverted");
    await act(async () => b.click());
  }
  expect(fx.open).not.toHaveBeenCalled();
  expect(byText("notes.quote").getAttribute("data-disabled-reason")).toBe("notes.quoteUnavailable");
});
