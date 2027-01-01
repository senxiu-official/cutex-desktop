// Shelf page icon and colour (owner 2026-12-16 「图标、改色做了么」): the page picker offers the shared grouped icon set
// (lib/folderIcons, the project picker's), every earlier page icon still draws, a colour tints the Rail icon readably in
// light and dark themes, and 自动 draws what the page shows (favicon, a word in its title, a file type) from data
// already in memory.
import { describe, expect, it } from "vitest";
import { BookOpen, ChartColumn, Cpu, File, Globe, LayoutGrid, Layers, Square, SquareCheck, SquareChevronRight } from "lucide-react";
import { pageGlyph, pageIconById, pageIconGroups, pageInkStyle } from "../src/renderer/src/lib/shelfIcons";
import { autoIconId } from "../src/renderer/src/lib/pageAutoIcon";
import { emptyLayout, keepLauncherPage, sanitizeLayout, setPageColor, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import { toolPartOf, toolRawOf } from "../src/renderer/src/lib/paneLayout";
import { FOLDER_ICON_BY_ID } from "../src/renderer/src/lib/folderIcons";
import { worstContrast } from "../src/renderer/src/lib/folderInk";

/** The 24 ids of the earlier fixed page icon list. */
const EARLIER = ["layers", "headphones", "file", "globe", "prompt", "list-todo", "bot", "users", "check", "image", "chart", "star", "folder", "code", "flag", "book", "home", "bell", "grid", "sun", "inbox", "square", "chat", "chatgpt"];

const stored = (pages: unknown[]) => ({
  open: true, activePage: "p1", seq: 20, overrides: {}, chips: [], instances: {},
  shelves: [{ id: "s1", side: "right", active: "p1", options: { allowMixing: false, railPlacement: "outer" } }],
  pages,
});

describe("page icons", () => {
  it("every earlier page icon still draws, the ones the shared set lacks with their own glyph", () => {
    for (const id of EARLIER) expect(pageIconById(id), id).toBeTruthy();
    expect(pageIconById("file")).toBe(File);
    expect(pageIconById("prompt")).toBe(SquareChevronRight);
    expect(pageIconById("check")).toBe(SquareCheck);
    expect(pageIconById("grid")).toBe(LayoutGrid);
    expect(pageIconById("square")).toBe(Square);
    expect(pageIconById("chart")).toBe(ChartColumn);
    // The rest are the shared set's own ids.
    for (const id of EARLIER.filter((i) => !["file", "prompt", "check", "grid", "square", "chart", "chat", "chatgpt", "book"].includes(i))) expect(FOLDER_ICON_BY_ID.has(id), id).toBe(true);
  });

  it("the picker offers the shared grouped set; an earlier pick outside it is shown first as the choice in use", () => {
    const ids = (current: string | null, q = "") => pageIconGroups(current, q, (g) => g).flatMap((g) => g.icons.map((i) => i.id));
    expect(new Set(ids(null))).toEqual(new Set(FOLDER_ICON_BY_ID.keys()));
    expect(ids("prompt")[0]).toBe("prompt");
    expect(ids("globe")[0]).not.toBe("globe");
    expect(ids(null, "cpu")).toContain("cpu");
    expect(pageIconGroups("prompt", "cpu", (g) => g).some((g) => g.id === "current")).toBe(false);
  });

  it("a stored layout keeps names, icons and colours; the earlier `chart` id loads as the shared `chart-column`", () => {
    const l = sanitizeLayout(stored([
      { id: "p1", groups: [], shelf: "s1", name: "硬件", icon: "chart", color: "#FA5252", kept: true, cards: [] },
      { id: "p2", groups: [], shelf: "s1", icon: "cpu", color: "red", kept: true, cards: [] },
      { id: "p3", groups: [], shelf: "s1", icon: "Not An Id!", kept: true, cards: [] },
      { id: "p4", groups: [], shelf: "s1", icon: "some-future-icon", kept: true, cards: [] },
    ]));
    expect(l.pages.map((p) => [p.name, p.icon, p.color])).toEqual([["硬件", "chart-column", "#fa5252"], [undefined, "cpu", undefined], [undefined, undefined, undefined], [undefined, "some-future-icon", undefined]]);
    // An id this build cannot draw shows 自动.
    expect(pageIconById("some-future-icon")).toBeNull();
    // The persisted pane layout carries both.
    const back = sanitizeLayout(toolRawOf(toolPartOf(l)));
    expect(back.pages.find((p) => p.id === "p1")).toMatchObject({ icon: "chart-column", color: "#fa5252" });
  });

  it("setPageColor / keepLauncherPage store a lowercase #rrggbb or nothing", () => {
    const l = sanitizeLayout(stored([{ id: "p1", groups: [], shelf: "s1", kept: true, cards: [] }]));
    const red = setPageColor(l, "p1", "#DC2626");
    expect(red.pages[0]!.color).toBe("#dc2626");
    expect(setPageColor(red, "p1", null).pages[0]!.color).toBeUndefined();
    expect(setPageColor(l, "p1", "nope")).toBe(l);
    const launcher: SideLayout = { ...emptyLayout(), pages: [{ id: "p9", groups: [], cards: [], launcher: true }] };
    const kept = keepLauncherPage(launcher, "p9", "Logs", "terminal", "#12B886");
    expect(kept.pages[0]).toMatchObject({ name: "Logs", icon: "terminal", color: "#12b886", kept: true });
  });
});

describe("page colour on the Rail", () => {
  it("reads in light and dark themes, white and pale yellow included", () => {
    for (const c of ["#ffffff", "#fab005", "#000000", "#4c8dff"]) {
      const s = pageInkStyle(c) as Record<string, string>;
      expect(worstContrast(s["--folder-ink-light"]!, "light"), c).toBeGreaterThanOrEqual(4.5);
      expect(worstContrast(s["--folder-ink-dark"]!, "dark"), c).toBeGreaterThanOrEqual(4.5);
    }
    expect(pageInkStyle(null)).toBeNull();
    expect(pageInkStyle("blue")).toBeNull();
  });
});

describe("自动", () => {
  const kindIcon = (kind: string) => (kind === "browser.service" ? Globe : kind === "x" ? Layers : null);
  const page = (title: string | undefined, favicon?: string) => ({
    glyph: pageGlyph({ cards: [{ id: "c1", kind: "browser.service", tabs: ["t1"], active: "t1", size: 1, collapsed: false }] } as never, kindIcon,
      (id) => (id === "t1" && title !== undefined ? { title, ...(favicon ? { favicon } : {}) } : undefined)),
  });

  it("a word in the title or a file type names an icon; ASCII words match whole words", () => {
    expect(autoIconId("硬件资源")).toBe("cpu");
    expect(autoIconId("Grafana Dashboard")).toBe("chart-column");
    expect(autoIconId("poster-final.png")).toBe("image");
    expect(autoIconId("report.pdf v3")).toBe("file-text");
    expect(autoIconId("bitmap tool")).toBeNull();
    expect(autoIconId("")).toBeNull();
    for (const id of ["cpu", "chart-column", "image", "file-text"]) expect(FOLDER_ICON_BY_ID.has(id)).toBe(true);
  });

  it("the shown tab's favicon (a data: image only), else the title's icon, else the pane kind's; a chosen icon wins", () => {
    expect(page("硬件资源").glyph).toEqual({ kind: "icon", Icon: Cpu });
    expect(page("x", "data:image/png;base64,AAAA").glyph).toEqual({ kind: "image", src: "data:image/png;base64,AAAA", fallback: Globe });
    expect(page("x", "https://example.com/favicon.ico").glyph).toEqual({ kind: "icon", Icon: Globe });
    expect(page(undefined).glyph).toEqual({ kind: "icon", Icon: Globe });
    const own = pageGlyph({ icon: "book-open", cards: [{ id: "c1", kind: "x", tabs: ["t1"], active: "t1", size: 1, collapsed: false }] } as never, kindIcon, () => ({ title: "硬件" }));
    expect(own).toEqual({ kind: "icon", Icon: BookOpen });
  });
});

// Owner 2026-12-18 (「为啥给 ChatGPT 搞了个齿轮」): a page holding ChatGPT's own pane but without its own icon (lost, or a
// page the pane was moved to) drew 自动 from the conversation title — 「设置」 gave the gear. A fixed page's kind with its
// own mark draws that mark in 自动, before the favicon and any title word; other panes keep 自动 as it was.
describe("brand panes in 自动", () => {
  const card = (kind: string) => ({ id: "c1", kind, tabs: ["t1"], active: "t1", size: 1, collapsed: false });
  const kinds: Record<string, unknown> = { "browser.site": pageIconById("chatgpt"), whatsapp: pageIconById("chat"), "browser.service": Globe };
  const kindIcon = (k: string) => (kinds[k] as never) ?? null;

  it("ChatGPT and WhatsApp panes draw their own mark whatever the tab's title or favicon says (old: the settings gear)", () => {
    for (const title of ["ChatGPT 设置", "Settings", "config review"]) {
      expect(pageGlyph({ cards: [card("browser.site")] } as never, kindIcon, () => ({ title }))).toEqual({ kind: "icon", Icon: pageIconById("chatgpt") });
    }
    expect(pageGlyph({ cards: [card("browser.site")] } as never, kindIcon, () => ({ title: "设置", favicon: "data:image/png;base64,AAAA" }))).toEqual({ kind: "icon", Icon: pageIconById("chatgpt") });
    expect(pageGlyph({ cards: [card("whatsapp")] } as never, kindIcon, () => ({ title: "Settings" }))).toEqual({ kind: "icon", Icon: pageIconById("chat") });
  });

  it("an icon the owner chose still wins, and other panes keep 自动's title words and favicon", () => {
    expect(pageGlyph({ icon: "book-open", cards: [card("browser.site")] } as never, kindIcon, () => ({ title: "设置" }))).toEqual({ kind: "icon", Icon: pageIconById("book-open") });
    expect(pageGlyph({ cards: [card("browser.service")] } as never, kindIcon, () => ({ title: "设置" }))).toEqual({ kind: "icon", Icon: pageIconById("settings") });
    expect(pageGlyph({ cards: [card("browser.service")] } as never, kindIcon, () => ({ title: "x", favicon: "data:image/png;base64,AAAA" })).kind).toBe("image");
  });
});
