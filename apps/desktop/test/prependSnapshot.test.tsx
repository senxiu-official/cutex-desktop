// @vitest-environment jsdom
// components/PrependSnapshot (perf 2026-12-01, 「全部」 filling in the background): the row being read is noted right
// before the commit that widens the window changes the DOM and put back right after it — a widening rendered in a
// transition may be committed long after it was asked for, the owner scrolling meanwhile.
import { act, createElement as h, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PrependSnapshot } from "../src/renderer/src/components/PrependSnapshot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));

describe("PrependSnapshot", () => {
  it("notes the reading row before the DOM changes and restores it after, only for an anchored widening", () => {
    const log: string[] = [];
    const rows = () => host.querySelectorAll("[data-row]").length;
    const anchor = { before: () => void log.push(`before:${rows()}`), after: () => void log.push(`after:${rows()}`) };
    let pending: { current: boolean } = { current: false };
    function List({ limit }: { limit: number }) {
      pending = useRef(pending.current);
      return h(PrependSnapshot, { limit, pending, anchor, children: Array.from({ length: limit }, (_, i) => h("div", { key: i, "data-row": "" })) });
    }
    act(() => root.render(h(List, { limit: 2 })));
    expect(log).toEqual([]);
    // A jump widens without asking for the anchor: nothing noted, nothing restored.
    act(() => root.render(h(List, { limit: 3 })));
    expect(log).toEqual([]);
    pending.current = true;
    act(() => root.render(h(List, { limit: 5 })));
    expect(log).toEqual(["before:3", "after:5"]);
    expect(pending.current).toBe(false);
    // Another render at the same window (streaming, a note) is not a widening.
    pending.current = true;
    act(() => root.render(h(List, { limit: 5 })));
    expect(log).toEqual(["before:3", "after:5"]);
  });
});
