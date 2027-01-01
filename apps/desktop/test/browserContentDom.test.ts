import { runInContext } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";
import { READ_CONTENT } from "../../../packages/browser-cdp/src/content";

// Execute the shipped fixed observer. jsdom has no layout, so supply layout only.
// Scripts and subresource loading remain disabled in the synthetic document.
const pages: JSDOM[] = [];
afterEach(() => { for (const page of pages.splice(0)) page.window.close(); });
function page(body: string) {
  const dom = new JSDOM("<!doctype html><body>" + body, { runScripts: "outside-only" });
  pages.push(dom);
  const win = dom.window;
  const box = () => new win.DOMRect(0, 0, 60, 20);
  Object.assign(win.Element.prototype, { getClientRects: () => [box()], getBoundingClientRect: box });
  Object.assign(win.Range.prototype, { getBoundingClientRect: box });
  Object.defineProperty(win.HTMLElement.prototype, "isContentEditable", { get() { return this.hasAttribute("contenteditable"); } });
  win.getComputedStyle = ((el: HTMLElement) => ({
    display: el.style.display || (el.matches("span,code,b,a,br") ? "inline" : "block"),
    visibility: el.style.visibility || "visible", opacity: el.style.opacity || "1", fontSize: el.style.fontSize || "16px",
    clip: "auto", clipPath: "none", overflowX: "", overflowY: "", webkitTextFillColor: el.style.color || "black",
  })) as unknown as typeof win.getComputedStyle;
  const observer = runInContext("(" + READ_CONTENT + ")", dom.getInternalVMContext());
  return (format = "text", heading: string | null = null, scope = "main", within?: string) =>
    observer.call(within ? win.document.querySelector(within) : win, format, scope, heading);
}

describe("visible content within the requested document range", () => {
  it("respects the same protected ancestors after a locator has returned a descendant ref", () => {
    const read = page('<main>Public <section data-sensitive><span id="child">PRIVATE</span></section>' +
      '<aside autocomplete="one-time-code">PRIVATE</aside></main>');
    expect(read().text).toBe("Public");
    expect(read("text", null, "within", "#child")).toEqual({ error: "stale_ref" });
  });
  it("uses the visible main, honors document scope, and includes only lower levels", () => {
    const read = page('<aside>Side</aside><main hidden>Hidden</main><div role="main"><h2>One <span>章</span></h2>' +
      '<section><p>A <b>B</b></p><div role="heading" aria-level="3">Sub</div><p>C</p></section><h1>Two</h1>Outside</div>');
    expect(read("text", "One 章").text).toBe("One 章\nA B\nSub\nC");
    expect(read().text).not.toContain("Side");
    expect(read("text", null, "document").text).toContain("Side");
    expect(read("text", "One").error).toBe("no_heading");
    expect(read("text", "one 章").error).toBe("no_heading");
  });
  it("rejects ambiguous main and heading ranges, without guessing a selector", () => {
    const read = page('<main><h2>Size</h2></main><main><h2>Size</h2></main>');
    expect(read().error).toBe("ambiguous_main");
    expect(read("text", "Size", "document").error).toBe("ambiguous_heading");
    expect(read("text", "h2", "document").error).toBe("no_heading");
  });
  it("clips the section even if the boundary appears inside a caption", () => {
    const read = page("<h2>Size</h2><table><caption>Caption<h2>Style</h2>outside</caption><tr><td>outside</td></tr></table>");
    expect(read("table", "Size").text).toBe("Caption\n");
  });
  it("retains one title, headers, empty cells, line boundaries and visible rows", () => {
    const read = page("<h2>Size</h2><table><tr><th>Version<th>Support<tr hidden><td>Skipped<tr><td>11<td><tr><td>12<td>Full<br>support</table>" +
      "<h2>Style</h2><table><caption>Other</caption><tr><td>Row</table>");
    expect(read("table", "Size").text).toBe("Size\nVersion\tSupport\n11\t\n12\tFull support\n");
    expect(read("table", "Style").text).toBe("Other\nRow\n");
  });
  it("keeps raw spaces, Unicode and line breaks when code runs across spans", () => {
    const read = page("<pre><code>a<span>  b</span>\n\t😀\n\n   <b>c</b>\n</code></pre>");
    expect(read("code").text).toBe("a  b\n\t😀\n\n   c\n");
    expect(read("code", null, "within", "code").text).toBe(read("code").text);
  });
  it("keeps a partial table read inside the requested row or group", () => {
    const read = page("<table><caption>Title</caption><thead><tr><th>Name</thead><tbody><tr><td>First<tr><td>Last</table>");
    expect(read("table", null, "within", "tbody").text).toBe("First\nLast\n");
    expect(read("table", null, "within", "tbody tr").text).toBe("First\n");
    expect(read("table", null, "within", "th").text).toBe("Name\n");
  });
  it("falls back to visible document JSON without parsing or returning hidden resources", () => {
    const read = page('<pre>{"a":  "shown"</pre><script type="application/json">SECRET</script>' +
      '<iframe srcdoc="SECRET"></iframe><style>SECRET</style><template>SECRET</template><noscript>SECRET</noscript>');
    expect(read("json")).toMatchObject({ text: '{"a":  "shown"', embeddedFrames: true });
    expect(read("text", null, "within", "iframe").error).toBe("unsupported_frame");
  });
  it.each(["hidden", "inert", 'aria-hidden="true"', 'style="opacity:0"', 'style="display:none"', 'style="visibility:hidden"',
    "contenteditable", 'role="textbox"'])("filters %s including direct descendant reads", attr => {
    const read = page('<p>public</p><div ' + attr + '><span>SECRET</span></div>');
    expect(read().text).toBe("public");
    expect(read("text", null, "within", "span").error).toBe("stale_ref");
  });
  it("excludes values and editor content even in preformatted blocks", () => {
    const read = page('<pre>safe<input type="password" value="SECRET"><textarea>SECRET</textarea>' +
      '<select><option>SECRET</option></select><span contenteditable>SECRET</span></pre>');
    for (const fmt of ["text", "code", "json"]) expect(read(fmt).text).toBe("safe");
  });
  it("fails closed on a scan limit without a false complete page", () => {
    const read = page("<main>" + "a".repeat(2 * 1024 * 1024 + 1) + "</main>");
    expect(read().error).toBe("too_large");
  });
});
