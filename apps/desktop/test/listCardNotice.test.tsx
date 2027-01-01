// @vitest-environment jsdom
// Long lists batch 1 on batch 2's shared notes (lib/failedAway, components/FailedAwayNotes):
// - review e4eedff49 P2 / 1803b20c1 P3: a card's notes stick at the top of the view over its rows and stop above
//   「全部」, which they never cover;
// - review 1803b20c1 P2: a row's failure line under a stuck note is not readable (it is said in the note too), and lines
//   are measured again when the notes change height.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars: Record<string, unknown> = {}) => (key === "list.moreN" ? `+${vars.n}` : key), locale: "en" }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ListCard } = await import("../src/renderer/src/components/ListCard");
const { readableInList } = await import("../src/renderer/src/lib/listPages");
const { FAILED_AWAY_RESIZED, useUnreadLines } = await import("../src/renderer/src/lib/failedAway");

it("measures only mounted failure lines once per scroll frame and drops a queued frame on unmount", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const ids = Array.from({ length: 500 }, (_, i) => String(i));
  const root = createRoot(host);
  function Probe() {
    useUnreadLines(ids, "data-t-measure");
    return <div data-list-top=""><p data-t-measure="0" /><p data-t-measure="2" /><div data-list-pager="" /></div>;
  }
  act(() => root.render(h(Probe)));
  const query = vi.spyOn(document, "querySelectorAll");
  const pager = vi.spyOn(host.querySelector("[data-list-pager]")!, "getBoundingClientRect");
  rect(host.querySelector("p")!, 20, 40);
  rect(host.querySelectorAll("p")[1]!, 40, 60);
  try {
    await act(async () => {
      for (let i = 0; i < 10; i++) window.dispatchEvent(new Event("scroll"));
      await new Promise(requestAnimationFrame);
    });
    expect(query.mock.calls.filter(([selector]) => selector === "[data-t-measure]")).toHaveLength(1);
    expect(pager).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("scroll"));
    act(() => root.unmount());
    await new Promise(requestAnimationFrame);
    expect(pager).toHaveBeenCalledTimes(1);
  } finally { query.mockRestore(); pager.mockRestore(); host.remove(); }
});

const rect = (el: Element, top: number, bottom: number) => { el.getBoundingClientRect = () => ({ top, bottom, height: bottom - top, left: 0, right: 500, width: 500, x: 0, y: top, toJSON: () => ({}) }) as DOMRect; };

it("a card's notes stick over its rows and end above 「全部」", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const items = Array.from({ length: 7 }, (_, i) => `row${i}`);
  act(() => root.render(h(ListCard<string>, { all: false, items, id: "t.card", text: (x) => [x], row: (x) => h("div", { key: x, "data-row": x }, x), basis: "b", order: "o", empty: "none", onAll: () => {},
    away: { attr: "data-t-away", notes: (rows) => [{ id: "row6", text: `failed beside ${rows.length}`, dismiss: "close", onDismiss: () => {} }] } })));
  const note = host.querySelector<HTMLElement>("[data-failed-away]")!;
  expect(note.textContent).toContain("failed beside 5");
  expect(note.className).toMatch(/\bsticky\b/);
  expect(note.className).toMatch(/\btop-0\b/);
  // Its sticky box holds the rows, not 「全部」: it stops above it.
  const box = note.parentElement!;
  expect(box.hasAttribute("data-list-preview-rows")).toBe(true);
  expect(box.querySelectorAll("[data-row]")).toHaveLength(5);
  const all = host.querySelector("[data-list-preview]")!.lastElementChild!;
  expect(box.contains(all)).toBe(false);
  expect(all.textContent).toContain("list.all");
  act(() => root.unmount());
  host.remove();
});

it("a line under a card's stuck note is not readable; one below it is", () => {
  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  document.body.append(scroller);
  const note = document.createElement("div");
  note.setAttribute("data-failed-away", "");
  const covered = document.createElement("p");
  const below = document.createElement("p");
  scroller.append(note, covered, below);
  rect(scroller, 100, 600);
  rect(note, 100, 162); // stuck at the top, opened
  rect(covered, 130, 150);
  rect(below, 200, 220);
  expect(readableInList(covered)).toBe(false);
  expect(readableInList(below)).toBe(true);
  // The note in its own place, not stuck (the card further down): it covers nothing above it.
  rect(note, 300, 330);
  expect(readableInList(covered)).toBe(true);
  scroller.remove();
});

it("lines are measured again when the notes change height", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const line = document.createElement("p");
  line.setAttribute("data-t-line", "a");
  document.body.append(line);
  let covered = false;
  line.getBoundingClientRect = () => ({ top: 10, bottom: 30, height: 20, left: 0, right: 10, width: 10, x: 0, y: 10, toJSON: () => ({}) }) as DOMRect;
  const note = document.createElement("div");
  note.setAttribute("data-failed-away", "");
  note.getBoundingClientRect = () => ({ top: 0, bottom: covered ? 40 : 5, height: covered ? 40 : 5, left: 0, right: 10, width: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.append(note);
  const seen: boolean[] = [];
  function Probe() { seen.push(useUnreadLines(["a"], "data-t-line").has("a")); return null; }
  const root = createRoot(host);
  act(() => root.render(h(Probe)));
  expect(seen.at(-1)).toBe(false);
  covered = true;
  act(() => { window.dispatchEvent(new Event(FAILED_AWAY_RESIZED)); });
  expect(seen.at(-1)).toBe(true);
  act(() => root.unmount());
  host.remove(); line.remove(); note.remove();
});

it("opening, folding or a new note tells the lines to be measured again", async () => {
  const { FailedAwayLines } = await import("../src/renderer/src/components/FailedAwayNotes");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const told = vi.fn();
  window.addEventListener(FAILED_AWAY_RESIZED, told);
  const note = (id: string) => ({ id, text: id, dismiss: "close", onDismiss: () => {} });
  act(() => root.render(h(FailedAwayLines, { notes: [note("a")], attr: "data-t-away" })));
  const first = told.mock.calls.length;
  expect(first).toBeGreaterThan(0);
  act(() => root.render(h(FailedAwayLines, { notes: [note("a"), note("b")], attr: "data-t-away" })));
  expect(told.mock.calls.length).toBe(first + 1);
  act(() => host.querySelector<HTMLButtonElement>("[data-failed-away-more]")!.click());
  expect(told.mock.calls.length).toBe(first + 2);
  // Opened: both, in full.
  expect([...host.querySelectorAll("[data-failed-away-all] [data-t-away]")].map((n) => n.getAttribute("data-t-away"))).toEqual(["a", "b"]);
  window.removeEventListener(FAILED_AWAY_RESIZED, told);
  act(() => root.unmount());
  host.remove();
});

// Review 7d2b22e99 P2: a row id may hold any character — 我的设备's merged rows are keyed 「name\nplatform」 — and is
// measured whole (the ids were joined and split on a newline, which cut that key in two and matched no line).
it("an id holding a newline (a merged 我的设备 row) is measured whole", async () => {
  const { mergeMyDevices } = await import("../src/renderer/src/lib/myDevices");
  const token = (tokenId: string) => ({ tokenId, name: "Pixel 9", platform: "android", userId: "u1" }) as never;
  const rows = mergeMyDevices([{ hostId: "a", hostLabel: "A", ownTokenId: null, tokens: [token("t1")] }, { hostId: "b", hostLabel: "B", ownTokenId: null, tokens: [token("t2")] }], () => "Pixel 9");
  const id = rows[0]!.key;
  expect(id).toContain("\n");
  const host = document.createElement("div");
  document.body.append(host);
  const line = document.createElement("p");
  line.setAttribute("data-t-device", id);
  line.getBoundingClientRect = () => ({ top: -40, bottom: -20, height: 20, left: 0, right: 10, width: 10, x: 0, y: -40, toJSON: () => ({}) }) as DOMRect;
  document.body.append(line);
  const seen: boolean[] = [];
  function Probe() { seen.push(useUnreadLines([id, "other"], "data-t-device").has(id)); return null; }
  const root = createRoot(host);
  act(() => root.render(h(Probe)));
  expect(seen.at(-1)).toBe(true);
  act(() => root.unmount());
  host.remove(); line.remove();
});

// Review 7d2b22e99 P3: folded, a long name is capped so the reason after it still shows; opened, both in full.
it("a long name is capped on the folded line; the reason keeps its own part", async () => {
  const { FailedAwayLines } = await import("../src/renderer/src/components/FailedAwayNotes");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const long = "x".repeat(64);
  act(() => root.render(h(FailedAwayLines, { notes: [{ id: "a", name: `${long}：`, text: "撤销结果未确认", dismiss: "close", onDismiss: () => {} }], attr: "data-t-away" })));
  const name = host.querySelector<HTMLElement>("[data-failed-away-name]")!;
  expect(name.textContent).toBe(`${long}：`);
  expect(name.className).toContain("max-w-[40%]");
  expect(name.className).toMatch(/\btruncate\b/);
  const reason = host.querySelector<HTMLElement>("[data-failed-away-text]")!;
  expect(reason.textContent).toBe("撤销结果未确认");
  expect(name.contains(reason)).toBe(false);
  act(() => host.querySelector<HTMLButtonElement>("[data-failed-away-more]")!.click());
  expect(host.querySelector("[data-failed-away-all] [data-failed-away-text]")!.textContent).toBe(`${long}： 撤销结果未确认`);
  act(() => root.unmount());
  host.remove();
});
