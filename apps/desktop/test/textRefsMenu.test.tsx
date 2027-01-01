// @vitest-environment jsdom
// Right-click on a reference written as text (owner 2026-12-14): the selection menu offers 「打开成果 …」 for an artifact
// link or `af-` ID in the selection, or under the pointer with nothing selected, and 「打开 cutex:…」 for the other link
// kinds. Artifacts go through the window search's lookup and open (lib/quickFind); other links open as a link chip
// does. Only a bounded slice of text is read (lib/textRefs).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POINT_SCAN, refAtPoint, SELECTION_SCAN_MAX, selectionRefs, textRefs, TEXT_REFS_MAX } from "../src/renderer/src/lib/textRefs";

const ID = "af-b4b1545a57ae4b0a88e07aaef8740c0f";
const REF = `cutex:artifact/${ID}@4`;

describe("textRefs", () => {
  it("artifact links (as the input bar reads them), af- IDs and other cutex links, ending where the sentence does", () => {
    const text = `复测单 ${REF}。另见“${ID}@2”、${ID} 和 cutex:service/hardware-monitor/`;
    expect(textRefs(text).map((r) => (r.kind === "artifact" ? r.query : r.href))).toEqual([REF, `cutex:artifact/${ID}@2`, `cutex:artifact/${ID}@latest`, "cutex:service/hardware-monitor/"]);
  });
  it("leaves hashes, longer words, URLs and queries alone", () => {
    for (const text of [`x${ID}`, `${ID}0`, `${ID.slice(3)}`, `https://h/x?ref=cutex:service/a`, `file:///a#cutex:service/a`, `see?cutex:service/a`]) expect(textRefs(text), text).toEqual([]);
  });
  // Review 0810850a P2·1: nothing guessed. An invalid or doubled version, an ID inside an invalid link, or a reference
  // cut by the scan limit is not offered; what is offered reads the same in Ctrl+K.
  it("does not offer invalid versions or IDs inside invalid links", () => {
    for (const bad of ["@0", "@001", "@abc", "@-1", "@", "@4@0", "@1234567890", "@4x", "@4.5"]) {
      expect(textRefs(`见 ${ID}${bad} 后文`), bad).toEqual([]);
      expect(textRefs(`见 cutex:artifact/${ID}${bad} 后文`), `link ${bad}`).toEqual([]);
    }
    expect(textRefs(`见 ${ID}@4. 后文`).map((r) => r.kind === "artifact" && r.query)).toEqual([`cutex:artifact/${ID}@4`]);
    expect(textRefs(`见 ${ID}@latest。`).map((r) => r.kind === "artifact" && r.version)).toEqual(["latest"]);
  });
  // Review 1db07b18 P3: a path, query or fragment after a bare ID makes it something else (Ctrl+K refuses the whole).
  it("does not offer a bare ID followed by a path, query or fragment", () => {
    for (const tail of ["/other", "?x=1", "#ref", "&a", "=1", "%20", "\\x", "~1", "+1"]) expect(textRefs(`见 ${ID}@4${tail} 后文`), tail).toEqual([]);
    for (const tail of [".", "。", "?", "!", ",", "”", "的报告", ". 下一句", ")"]) expect(textRefs(`见 ${ID}@4${tail}`).length, tail).toBe(1);
  });
  it("does not offer a reference cut by the selection limit or the pointer window", () => {
    const valid = `${ID}@123`;
    for (const keep of [ID.length - 3, ID.length, ID.length + 1, ID.length + 2, ID.length + 3]) {
      const pad = "字".repeat(SELECTION_SCAN_MAX - keep);
      expect(selectionRefs(`${pad}${valid} 后文`), String(keep)).toEqual([]);
    }
    expect(selectionRefs(`${"字".repeat(SELECTION_SCAN_MAX - valid.length - 2)} ${valid} 后文`).map((r) => r.kind === "artifact" && r.version)).toEqual([123]);
    const longPath = `cutex:service/${"a".repeat(POINT_SCAN * 2)}/`;
    expect(refAtPoint(`见 ${longPath} 后文`, 4)).toBeNull();
  });
  // P2·4: agent links name their host by label; the menu leaves them to the input bar.
  it("does not offer agent links", () => {
    expect(textRefs("见 cutex:agent/cutex.ag-other@EVA%2002 和 [@x@Remote](cutex:agent/cutex.ag-other@Remote)")).toEqual([]);
  });
  // P3: every kind shares the word / URL / query boundary.
  it("does not take artifacts out of URLs, queries or longer words", () => {
    for (const text of [`https://h/x/?ref=cutex:artifact/${ID}@4`, `xcutex:artifact/${ID}@4`, `file:///a/${ID}@4`, `see?${ID}@4`, `a=${ID}`, `smb://h/x;${ID}@4`]) expect(textRefs(text), text).toEqual([]);
  });
  it("offers at most a few distinct references from a selection, read up to its limit", () => {
    expect(selectionRefs(`${REF} ${REF} ${ID}@4`).length).toBe(1);
    expect(selectionRefs(`${REF} ${ID}@3`).length).toBe(2);
    expect(selectionRefs(Array.from({ length: 10 }, (_, i) => `cutex:service/s${i}/`).join(" ")).length).toBe(TEXT_REFS_MAX);
    expect(selectionRefs(`${"x ".repeat(3000)}${REF}`)).toEqual([]);
  });
  it("finds the reference under the pointer only, reading nearby text", () => {
    const text = `${"前文 ".repeat(1000)}复测单 ${REF}。后文`;
    const at = text.indexOf(REF);
    expect(refAtPoint(text, at + 20)).toMatchObject({ kind: "artifact", query: REF, start: at, end: at + REF.length });
    expect(refAtPoint(text, at - 3)).toBeNull();
    expect(refAtPoint(text, 10)).toBeNull();
    expect(POINT_SCAN).toBeLessThan(1000);
  });
  it("stays linear on long punctuation runs", () => {
    const run = (n: number) => {
      const text = `cutex:service/a${".".repeat(n)}x ${ID}${"-".repeat(n)}`;
      const t0 = performance.now();
      textRefs(text);
      return performance.now() - t0;
    };
    run(2000);
    expect(run(200000)).toBeLessThan(300);
  });
});

const m = vi.hoisted(() => ({
  menus: [] as { x: number; y: number; entries: unknown[] }[],
  found: [] as unknown[],
  opened: [] as unknown[],
  openResult: { status: "opened" } as unknown,
  notices: [] as unknown[],
}));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuAt: (x: number, y: number, entries: unknown[]) => void m.menus.push({ x, y, entries }) }));
vi.mock("../src/renderer/src/lib/quickFind", () => ({ quickFind: (q: string, o: unknown) => (m.found.push([q, o]), true) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { refs: { open: async (ref: unknown) => (m.opened.push(ref), m.openResult) } } }));
vi.mock("../src/renderer/src/lib/refActions", () => ({ refActionEntries: () => [{ label: "解释这段", onSelect: () => {} }] }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (k: string, v?: Record<string, string>) => (v ? `${k}:${Object.values(v).join(",")}` : k) }));
vi.mock("../src/renderer/src/store", () => ({ agentHost: () => "focus-host", useApp: { getState: () => ({ notify: (...a: unknown[]) => void m.notices.push(a) }) } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { selectionContextMenu } = await import("../src/renderer/src/lib/selectionMenu");

describe("the selection menu", () => {
  let host: HTMLDivElement, root: Root;
  let from: unknown = { hostId: "h1", sessionId: "s1" };
  beforeEach(() => {
    m.menus = [];
    m.found = [];
    m.opened = [];
    m.notices = [];
    from = { hostId: "h1", sessionId: "s1" };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.getSelection()?.removeAllRanges();
    delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
  });
  const render = (text: string) => act(() => root.render(h("p", { onContextMenu: (e: never) => selectionContextMenu(e, () => from as never) }, text)));
  const rightClick = () => act(() => void host.querySelector("p")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 6 })));
  const labels = () => (m.menus.at(-1)?.entries ?? []).map((e) => (typeof e === "string" ? e : (e as { label: string }).label));
  const pick = (label: string) => (m.menus.at(-1)!.entries.find((e) => typeof e === "object" && (e as { label: string }).label.startsWith(label)) as { onSelect(): void }).onSelect();
  const select = (text: string) => {
    const node = host.querySelector("p")!.firstChild!;
    const range = document.createRange();
    const at = node.textContent!.indexOf(text);
    range.setStart(node, at);
    range.setEnd(node, at + text.length);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  };
  const pointAt = (text: string) => {
    const node = host.querySelector("p")!.firstChild!;
    (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint = () => ({ offsetNode: node, offset: node.textContent!.indexOf(text) + 5 });
  };

  it("a selection holding an artifact link: 打开成果 first, then the selection actions; opens through the search", () => {
    render(`复测单 ${REF}。`);
    select(`复测单 ${REF}。`);
    rightClick();
    expect(labels()).toEqual([`menu.openArtifactRef:${ID.slice(0, 11)}… v4`, "separator", "解释这段", "separator", "menu.copy"]);
    pick("menu.openArtifactRef");
    expect(m.found).toEqual([[REF, { openWhenFound: true, view: window }]]);
  });
  it("text of no agent with a reference: the open and Copy instead of the native menu", () => {
    from = null;
    render(`see ${ID}`);
    select(`see ${ID}`);
    rightClick();
    expect(labels()).toEqual([`menu.openArtifactRef:${ID.slice(0, 11)}…`, "separator", "menu.copy"]);
  });
  it("nothing selected: the reference under the pointer, with copying it", async () => {
    render(`复测单 ${REF} 和 cutex:service/hardware-monitor/ 见上`);
    pointAt("cutex:service/hardware-monitor/");
    rightClick();
    expect(labels()).toEqual(["menu.openCutexLink:cutex:service/hardware-monitor/", "separator", "menu.copyRef"]);
    pick("menu.openCutexLink");
    await act(async () => {});
    expect(m.opened).toEqual([expect.objectContaining({ hostId: "h1", kind: "service", key: "hardware-monitor/" })]);
  });
  it("a link that cannot open says why", async () => {
    m.openResult = { status: "unavailable", reason: "module-off" };
    render("cutex:service/x/");
    pointAt("cutex:service/x/");
    rightClick();
    pick("menu.openCutexLink");
    await act(async () => {});
    expect(m.notices).toEqual([["gutter.unavailable:gutter.reason.module-off", "error"]]);
    m.openResult = { status: "opened" };
  });
  it("nothing selected and no reference under the pointer: the event goes on", () => {
    render(`复测单 ${REF} 见上`);
    pointAt("见上");
    rightClick();
    expect(m.menus).toEqual([]);
  });
});
