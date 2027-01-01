import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { LOCATE } from "../../../packages/browser-cdp/src/locator-page";
import { controlState } from "../../../packages/browser-cdp/src/evidence";
import { parseBrowserFindQuery, type BrowserLocatorStep } from "@cutex-desktop/browser-protocol";

// Run the actual isolated-world declaration with local DOM nodes. The Electron fixture
// checks Chromium's real layout and AX behavior separately.
function page(html: string) {
  const { window } = new JSDOM(html);
  const { document, Element, Node, NodeFilter } = window;
  Element.prototype.checkVisibility = function () { return !this.closest("[hidden]"); };
  Element.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, 200, 40);
  const context = { document, Element, Node, NodeFilter, getComputedStyle: () => ({ overflowX: "visible", overflowY: "visible", display: "block" }),
    innerWidth: 800, innerHeight: 500 };
  const locate = runInNewContext("(" + LOCATE + ")", context);
  const find = (locator: BrowserLocatorStep[], options = {}, includeState = false) =>
    locate({ ...parseBrowserFindQuery({ locator, ...options }), includeState }, []);
  return { find, document };
}
const css = (value: string): BrowserLocatorStep => ({ by: "css", value });

describe("main-frame locator matching", () => {
  it("projects B state on C candidates without reading values or enabling a query-supplied switch", () => {
    const f = page('<input type="checkbox"><input type="checkbox" checked disabled><h4>Section</h4>' +
      '<input id="t" readonly value="PRIVATE"><span role="tab" aria-selected="false" aria-expanded="true"></span>');
    f.document.querySelector("input")!.indeterminate = true;
    expect(f.find([css("input")]).summary.nodes[0]).not.toHaveProperty("properties");
    expect(() => f.find([css("input")], { includeState: true })).toThrow();
    const observe = (selector: string) => f.find([css(selector)], {}, true).summary.nodes
      .map((node: { properties: unknown }) => controlState(node.properties));
    expect(observe("input")).toEqual([
      { checked: "mixed", disabled: false, editable: false }, { checked: true, disabled: true, editable: false },
      { disabled: false, editable: false },
    ]);
    expect(observe("h4")).toEqual([{ level: 4 }]);
    expect(observe("span")).toEqual([{ selected: false, expanded: true, disabled: false }]);
    expect(JSON.stringify(f.find([css("#t")], {}, true).summary)).not.toContain("PRIVATE");
  });
  it("keeps sensitive ancestors out of names and visible text even when an inner CSS node is selected", () => {
    const f = page('<div data-sensitive><button id="child" aria-label="PRIVATE">PRIVATE</button></div>');
    expect(f.find([css("#child")]).summary.nodes[0].name).toBe("");
    expect(f.find([css("#child")]).summary).not.toHaveProperty("text");
    expect(f.find([{ by: "text", value: "PRIVATE" }]).summary.count).toBe(0);
  });
  it("applies descendant scopes, hasText and last in DOM order, deduplicating nested roots", () => {
    const f = page('<section><section><p class="row">A <button>Save</button></p><p class="row">B <button id="b">Save</button></p></section></section><button>Save</button>');
    expect(f.find([css("section"), css("p.row button")]).summary.count).toBe(2);
    expect(f.find([css("p.row"), css("section button")]).summary.count).toBe(0);
    for (const filter of [{ hasText: "b" }, { nth: -1 }, { nth: 1 }])
      expect(f.find([{ ...css("p.row"), ...filter }, { by: "text", value: "  SAVE " }]).target.id).toBe("b");
    expect(f.find([{ ...css("p.row"), nth: 2 }]).summary.count).toBe(0);
    expect(f.find([{ by: "text", value: "SAVE", exact: true }]).summary.count).toBe(0);
  });
  it("keeps quoted attribute spaces and never searches iframe markup", () => {
    const f = page('<div><button title="two words">Here</button><iframe srcdoc="<button>Other</button>"></iframe></div>');
    expect(f.find([css('div button[title="two words"]')]).summary).toMatchObject({ count: 1, frames: true });
    expect(f.find([css("iframe")]).summary.count).toBe(0);
    expect(f.find([{ by: "text", value: "Other" }]).summary.count).toBe(0);
  });
  it.each([
    ['<label for="target">User name</label><input id="target">', "label"],
    ['<label>User name <input id="target"></label>', "label"],
    ['<span id="u">User</span><span id="n">name</span><input aria-labelledby="u n" id="target">', "label"],
    ['<textarea aria-label="User name" id="target"></textarea>', "label"],
    ['<input placeholder="User name" id="target">', "placeholder"],
  ] as const)("maps %s to the labelled control", (html, by) => {
    const f = page(html);
    expect(f.find([{ by, value: "user  NAME" }]).target.id).toBe("target");
    expect(f.find([{ by, value: "user name", exact: true }]).summary.count).toBe(0);
  });
  it("excludes sensitive subtrees, form values and hidden text from the output and filters", () => {
    const f = page('<section id="public">Shown <span hidden>secret</span><input type="password" value="secret"><textarea>secret</textarea>' +
      '<div contenteditable="true"><b>secret</b></div><div id="otp"><i>secret</i></div><script>secret</script></section>');
    const { summary } = f.find([css("#public")]);
    expect(summary.text).toBe("Shown");
    expect(JSON.stringify(summary)).not.toContain("secret");
    expect(f.find([{ by: "text", value: "secret" }]).summary.count).toBe(0);
    expect(f.find([{ ...css("section"), hasText: "secret" }]).summary.count).toBe(0);
    expect(f.find([css("input")]).summary).not.toHaveProperty("text");
  });
  it("clips visible text by code point and caps the list without losing count", () => {
    const f = page("<div>" + "🌏".repeat(5000) + "</div>" + "<button>Save</button>".repeat(110));
    expect(f.find([css("div")]).summary.text).toBe("🌏".repeat(4096));
    const { summary } = f.find([css("button")]);
    expect(summary.count).toBe(110);
    expect(summary.nodes).toHaveLength(100);
  });
  it("filters on the complete text before projecting a bounded candidate name", () => {
    const prefix = "🌏".repeat(5000);
    const f = page(`<ul><li class="row">${prefix}first</li><li id="last" class="row">${prefix}last</li></ul>`);
    for (const step of [{ ...css("li.row"), hasText: "last" }, { by: "text", value: "last" }] as const) {
      const { target, summary } = f.find([step]);
      expect(target.id).toBe("last");
      expect(summary).toMatchObject({ count: 1, text: "🌏".repeat(4096),
        nodes: [{ name: "🌏".repeat(4096), truncated: true }] });
    }
    expect(f.find([{ by: "text", value: "🌏".repeat(256), exact: true }]).summary.count).toBe(0);
    const all = f.find([css("li.row")], { strict: false, state: "visible" }).summary;
    expect(all).toMatchObject({ count: 2, anyVisible: true });
    expect(all.nodes).toEqual(Array(2).fill({ role: "listitem", name: "🌏".repeat(256), truncated: true }));
  });
  it("tries alternative points but rejects a nested control and redacts the blocker", () => {
    const f = page('<div id="target"><button>Danger</button></div><button id="overlay" aria-label="Password 1234567"></button>');
    const overlay = f.document.getElementById("overlay")!, target = f.document.getElementById("target")!;
    const locate = () => f.find([css("#target")], { state: "actionable" }).summary;
    f.document.elementFromPoint = x => x > 50 ? overlay : target;
    expect(locate().position).toEqual([0, 0, 200, 40, 30, 20]);
    f.document.elementFromPoint = () => target.firstElementChild;
    expect(locate().reason).toBe("covered");
    f.document.elementFromPoint = () => overlay;
    expect(locate()).toMatchObject({ reason: "covered", blocker: { role: "button", name: "" } });
  });
});
