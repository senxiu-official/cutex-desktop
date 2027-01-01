// @vitest-environment jsdom
// Review 7dc3e66ea (focus): a list whose container mounted after the page (no rows at first) lost the focus when a row
// went; two lists each remembered their own last row, so removing rows from both moved the focus by an older one.
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { INBOX_ROW, useKeepRowFocus } from "../src/renderer/src/lib/inboxRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function List({ keys }: { keys: string[] }) {
  const root = useRef<HTMLDivElement>(null);
  useKeepRowFocus(root, keys);
  // Mounted only with rows, as the approvals page does.
  return keys.length ? h("div", { ref: root }, keys.map((key) => h("div", { key, tabIndex: -1, [INBOX_ROW]: key }, h("button", null, key)))) : null;
}

let root: Root; let el: HTMLDivElement;
beforeEach(() => { el = document.createElement("div"); document.body.append(el); root = createRoot(el); });
afterEach(() => { act(() => root.unmount()); el.remove(); });
const page = (a: string[], b: string[]) => act(() => root.render(h("div", null, h(List, { keys: a }), h(List, { keys: b }))));
const button = (key: string) => [...el.querySelectorAll("button")].find((x) => x.textContent === key)!;
const focused = () => document.activeElement?.getAttribute(INBOX_ROW);

it("a list that had no rows when the page opened still moves the focus to the next row", () => {
  page([], []);
  page(["p1", "p2", "p3"], []);
  act(() => button("p2").focus());
  page(["p1", "p3"], []);
  expect(focused()).toBe("p3");
});

it("rows leaving two lists at once: the focus follows the row that held it last", () => {
  page(["r1", "r2", "r3"], ["c1", "c2", "c3"]);
  act(() => button("r2").focus());
  act(() => button("c2").focus());
  page(["r1", "r3"], ["c1", "c3"]);
  expect(focused()).toBe("c3");
});
