// @vitest-environment jsdom
// One look for modal dialogs (UI audit 2026-12-17 P0-2; docs/ui/dialog.md): every overlay dialog draws its scrim with
// lib/dialogShell (position 10vh, the dialog band, a press outside cancels), every native <dialog> its class with
// dialogNative(), and a closed dialog gives the focus back to what opened it.
import { act, createElement as h, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogShell } from "../src/renderer/src/components/DialogShell";
import { CHILD_DIALOG_KEYUP_TIMEOUT_MS, dialogNative, dialogPanel, dialogReturnFocus, dialogScrim, trackDialogFocus } from "../src/renderer/src/lib/dialogShell";
import { prepareDeskDocument } from "../src/renderer/src/lib/deskWindows";
import { type AstNode, importAt, jsxTags, traverseSource } from "./helpers/jsxTitles";
import { stripComments } from "./helpers/stripComments";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = host = null;
});

function mount(node: React.ReactNode) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(node));
}

describe("DialogShell", () => {
  it("gives the focus back to the opener when it closes, also when the dialog focused its own field", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null,
        h("button", { id: "opener", onClick: () => set(true) }, "open"),
        open && h(DialogShell, { "aria-label": "d", children: h("input", { id: "field", autoFocus: true }) }));
    }
    mount(h(App));
    const opener = document.getElementById("opener")!;
    opener.focus();
    act(() => setOpen(true));
    expect(document.activeElement?.id).toBe("field");
    await act(async () => { setOpen(false); });
    expect(document.activeElement).toBe(opener);
  });

  it("leaves the focus where the dialog sent it (a page it opened)", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null,
        h("button", { id: "opener" }, "open"),
        h("input", { id: "elsewhere" }),
        open && h(DialogShell, null, h("input", { id: "field", autoFocus: true })));
    }
    mount(h(App));
    document.getElementById("opener")!.focus();
    act(() => setOpen(true));
    const elsewhere = document.getElementById("elsewhere")!;
    elsewhere.focus();
    await act(async () => { setOpen(false); });
    expect(document.activeElement).toBe(elsewhere);
  });

  it("a press on the scrim dismisses without moving the focus, a press in the panel does not dismiss", async () => {
    const onDismiss = vi.fn();
    mount(h(DialogShell, { onDismiss, children: h("button", { id: "inside" }, "x") }));
    const scrim = document.querySelector("[data-dialog-scrim]")!;
    const inside = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => document.getElementById("inside")!.dispatchEvent(inside));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(inside.defaultPrevented).toBe(false);
    // Not prevented, the press would focus a focusable box around the scrim (sample page: a tabIndex container), and the
    // closed dialog would leave the focus there instead of on the opener.
    const outside = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => scrim.dispatchEvent(outside));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(outside.defaultPrevented).toBe(true);
  });

  it("the frame: 10vh from the top, the dialog band, radius 20, e3, a width step that never outgrows the window", async () => {
    expect(dialogScrim().className).toContain("pt-[10vh]");
    expect(dialogScrim({ layer: 152 }).className).toContain("z-[152]");
    const panel = dialogPanel({ width: "md" });
    for (const c of ["rounded-dialog", "shadow-e3", "bg-surface", "w-[30rem]", "max-w-[calc(100vw-2rem)]"]) expect(panel).toContain(c);
    const native = dialogNative({ width: "lg" });
    for (const c of ["mt-[10vh]", "rounded-dialog", "shadow-e3", "backdrop:bg-black/30", "w-[36rem]"]) expect(native).toContain(c);
  });
});


// Review 2026-12-18: nested dialogs, a dialog in another window's document, a key that closes, the right button, length.
describe("DialogShell focus and frame (review 2026-12-18)", () => {
  it("closing a nested dialog gives the focus back to the parent dialog's button, not past it", async () => {
    let setChild: (open: boolean) => void = () => {};
    function App() {
      const [child, set] = useState(false);
      setChild = set;
      return h("div", null,
        h("button", { id: "page" }, "page"),
        h(DialogShell, { children: h("button", { id: "parent-btn" }, "archive") }),
        child && h(DialogShell, { layer: 151, children: h("input", { id: "child-field", autoFocus: true }) }));
    }
    document.body.appendChild(document.createElement("div"));
    mount(h(App));
    document.getElementById("page")!.focus();
    const parentBtn = document.getElementById("parent-btn")!;
    parentBtn.focus();
    act(() => setChild(true));
    expect(document.activeElement?.id).toBe("child-field");
    await act(async () => { setChild(false); });
    expect(document.activeElement).toBe(parentBtn);
  });

  it("the first dialog in a desk window's document gives the focus back too (the document is followed when prepared)", async () => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    const win = frame.contentWindow!;
    const handle = prepareDeskDocument("desk-test", win, document);
    const doc = win.document;
    const button = doc.body.appendChild(doc.createElement("button"));
    button.focus();
    expect(doc.activeElement).toBe(button);
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return open ? h(DialogShell, { children: h("input", { id: "field", autoFocus: true }) }) : null;
    }
    const r = createRoot(handle.root);
    act(() => r.render(h(App)));
    act(() => setOpen(true));
    expect((doc.activeElement as HTMLElement | null)?.id).toBe("field");
    await act(async () => { setOpen(false); });
    expect(doc.activeElement).toBe(button);
    act(() => r.unmount());
    handle.dispose();
    frame.remove();
  });

  it("closed while a key is down: the focus goes back on the keyup, so the key never reaches the opener", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null, h("button", { id: "opener" }, "open"), open && h(DialogShell, { children: h("input", { autoFocus: true }) }));
    }
    mount(h(App));
    const opener = document.getElementById("opener")!;
    opener.focus();
    act(() => setOpen(true));
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" })); });
    await act(async () => { setOpen(false); });
    expect(document.activeElement).not.toBe(opener);
    act(() => { document.body.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" })); });
    expect(document.activeElement).toBe(opener);
  });

  it("waits for the child dialog's closing key to be released in the owner document", async () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const scrim = document.body.appendChild(document.createElement("div"));
    scrim.appendChild(document.createElement("button")).focus();
    const returnFocus = dialogReturnFocus(scrim)!;
    scrim.remove();
    const child = document.implementation.createHTMLDocument();
    trackDialogFocus(child);
    child.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape" }));
    returnFocus(child);
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", code: "Escape" }));
    expect(document.activeElement).toBe(opener);
  });

  it("recovers a lost child keyup without delivering a repeated activation key to the opener", async () => {
    vi.useFakeTimers();
    try {
      const opener = document.body.appendChild(document.createElement("button"));
      const activation = vi.fn();
      opener.addEventListener("keydown", activation);
      opener.focus();
      const scrim = document.body.appendChild(document.createElement("div"));
      scrim.appendChild(document.createElement("button")).focus();
      const returnFocus = dialogReturnFocus(scrim)!;
      scrim.remove();
      const child = document.implementation.createHTMLDocument();
      trackDialogFocus(child);
      child.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter" }));
      returnFocus(child);
      await Promise.resolve();
      // The owner window can reactivate at its body while waiting for the real key-up.
      document.body.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      vi.advanceTimersByTime(CHILD_DIALOG_KEYUP_TIMEOUT_MS - 1);
      expect(document.activeElement).toBe(document.body);
      vi.advanceTimersByTime(1);
      expect(document.activeElement).toBe(opener);
      const press = { key: "Enter", code: "Enter", bubbles: true, cancelable: true };
      expect(opener.dispatchEvent(new KeyboardEvent("keydown", { ...press, repeat: true }))).toBe(false);
      expect(activation).not.toHaveBeenCalled();
      opener.dispatchEvent(new KeyboardEvent("keydown", press));
      expect(activation).toHaveBeenCalledOnce();
      document.dispatchEvent(new KeyboardEvent("keyup", press));
    } finally { vi.useRealTimers(); }
  });

  // Review 2026-12-18 r3: lost key-ups piled up one wait per close (128 closes kept 128 closed scrims). One wait per
  // document now, holding only the opener; the history drops what left the page.
  it("many closes while a key is down keep one wait and no closed dialog's node", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null, h("button", { id: "opener" }, "open"), open && h(DialogShell, { children: h("input", { autoFocus: true }) }));
    }
    mount(h(App));
    const opener = document.getElementById("opener")!;
    opener.focus();
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" })); });
    for (let i = 0; i < 128; i++) {
      act(() => setOpen(true));
      await act(async () => { setOpen(false); });
    }
    const s = trackDialogFocus(document);
    expect(s.pending).toBe(opener);
    act(() => { document.body.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" })); });
    expect(document.activeElement).toBe(opener);
    expect(s.pending).toBe(null);
    expect(s.history.every((el) => el.isConnected)).toBe(true);
  });

  it("the window losing the focus between the close and its microtask drops the return", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null, h("button", { id: "opener" }, "open"), open && h(DialogShell, { children: h("input", { autoFocus: true }) }));
    }
    mount(h(App));
    const opener = document.getElementById("opener")!;
    opener.focus();
    act(() => setOpen(true));
    act(() => setOpen(false)); // the return is queued, not run yet
    window.dispatchEvent(new Event("blur"));
    await act(async () => {});
    expect(document.activeElement).not.toBe(opener);
  });

  it("a parent and its child dialog closed together give the focus to the parent's opener", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null,
        h("button", { id: "page" }, "page"),
        open && h(DialogShell, { children: h("button", { id: "parent-btn" }, "archive") }),
        open && h(DialogShell, { layer: 151, children: h("input", { id: "child-field", autoFocus: true }) }));
    }
    mount(h(App));
    const page = document.getElementById("page")!;
    page.focus();
    act(() => setOpen(true));
    document.getElementById("parent-btn")!.focus();
    document.getElementById("child-field")!.focus();
    await act(async () => { setOpen(false); });
    expect(document.activeElement).toBe(page);
  });

  it("StrictMode's mount-time cleanup and ref re-run leave the focus in the dialog (hidden Electron, review r2)", async () => {
    let setOpen: (open: boolean) => void = () => {};
    function App() {
      const [open, set] = useState(false);
      setOpen = set;
      return h("div", null, h("button", { id: "opener" }, "open"), open && h(DialogShell, { children: h("input", { id: "field", autoFocus: true }) }));
    }
    mount(h(StrictMode, null, h(App)));
    const opener = document.getElementById("opener")!;
    opener.focus();
    await act(async () => { setOpen(true); });
    expect(document.activeElement?.id).toBe("field");
    await act(async () => { setOpen(false); });
    expect(document.activeElement).toBe(opener);
  });

  it("only the primary button on the scrim cancels", async () => {
    const onDismiss = vi.fn();
    mount(h(DialogShell, { onDismiss, children: "x" }));
    const scrim = document.querySelector("[data-dialog-scrim]")!;
    act(() => { scrim.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 })); });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => { scrim.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("long content scrolls inside by default (80vh), in both kinds and the shell", async () => {
    for (const cls of [dialogPanel(), dialogNative(), dialogPanel({ width: "md", className: "p-4" })]) {
      expect(cls).toContain("max-h-[80vh]");
      expect(cls).toContain("overflow-y-auto");
    }
    expect(dialogPanel({ scroll: false })).toContain("max-h-[80vh]");
    expect(dialogPanel({ scroll: false })).not.toContain("overflow-y-auto");
    mount(h(DialogShell, { children: "x" }));
    expect(document.querySelector("[data-dialog-shell]")!.className).toContain("overflow-y-auto");
  });
});

// Source guards: a new dialog that hand-builds its scrim / frame instead of lib/dialogShell fails here.
const BASE = resolve(__dirname, "../src/renderer/src");
const rel = (p: string) => relative(BASE, p).replace(/\\/g, "/");
function sources(dir = BASE): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}
// Not dialogs: media viewers on a dark scrim, the column-pick shield, the quick switcher (a float, 040 §2.1 F).
const NOT_DIALOGS = new Set(["components/ImageEditor.tsx", "components/ImageThumbs.tsx", "components/ColumnPickLayer.tsx", "modules/quick-switch/Palette.tsx"]);

/** Class strings that make a dimmed full-window layer by hand: fixed + inset-0 + a translucent black / foreground fill, any order. */
export function ownScrims(code: string): string[] {
  const strings = [...code.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
  return strings.filter((s) => {
    const tokens = s.split(/\s+/);
    return tokens.includes("fixed") && tokens.includes("inset-0") && tokens.some((t) => /^bg-(?:black|foreground|neutral-\d+|gray-\d+|zinc-\d+)\/\d+$/.test(t));
  });
}

/**
 * Native <dialog> tags whose own className does not come from the shell: a call of `dialogNative` imported from
 * lib/dialogShell, or `DIALOG` imported from ./upgradeLook (itself dialogNative). Read from the JSX tree, so a child's
 * class, a same-named local constant or parameter (resolved by scope, r3), a string "<dialog>" or a comment do not
 * count (review 2026-12-18 r2).
 */
export function ownNativeDialogs(code: string): { line: number; why: string }[] {
  const out: { line: number; why: string }[] = [];
  traverseSource(code, {
    JSXOpeningElement(path: { node: AstNode; get(key: string): any }) {
      const n = path.node;
      if (n.name.type !== "JSXIdentifier" || n.name.name !== "dialog") return;
      const attr = (n.attributes as AstNode[]).find((a) => a.type === "JSXAttribute" && a.name.name === "className");
      const e = attr?.value?.type === "JSXExpressionContainer" ? attr.value.expression : null;
      // resolved where the tag is, so a parameter or local of the same name shadows the import
      const ok = (e?.type === "CallExpression" && e.callee.type === "Identifier" && /(^|\/)lib\/dialogShell#dialogNative$/.test(importAt(path as never, e.callee.name) ?? ""))
        || (e?.type === "Identifier" && importAt(path as never, e.name) === "./upgradeLook#DIALOG");
      if (!ok) out.push({ line: n.loc?.start.line ?? 0, why: attr ? "className not from dialogNative()" : "no className" });
    },
  });
  return out.sort((a, b) => a.line - b.line);
}

describe("every dialog uses the shell", () => {
  const files = sources();

  it("no overlay builds its own dimmed full-window scrim", async () => {
    const own = files.filter((p) => !NOT_DIALOGS.has(rel(p)) && ownScrims(stripComments(readFileSync(p, "utf8"))).length).map(rel);
    expect(own).toEqual([]);
  });

  it("every native <dialog> takes its class from dialogNative(); all of today's 11 are seen", async () => {
    const seen: string[] = [];
    const own: string[] = [];
    for (const p of files) {
      const code = readFileSync(p, "utf8");
      if (!code.includes("<dialog")) continue; // parse only the files that can hold one
      const tags = jsxTags(code).filter((t) => t.name === "dialog");
      if (tags.length) seen.push(rel(p));
      for (const t of ownNativeDialogs(code)) own.push(`${rel(p)}:${t.line} ${t.why}`);
    }
    expect(own).toEqual([]);
    expect(seen.sort()).toEqual([
      "components/ProjectDeleteDialog.tsx", "components/TypedRuleConfirmation.tsx", "components/settings/AccountCleanupDialog.tsx",
      "components/settings/IdentityKeyDialog.tsx",
      "components/settings/ProfileModelDialog.tsx", "components/settings/ProfilePictureCrop.tsx", "components/settings/SwitchGroupsButton.tsx",
      "modules/delegations/StopDialog.tsx",
      "modules/delegations/UpgradeMembers.tsx", "modules/owner-variables/EditorDialog.tsx", "modules/storage/CleanupSection.tsx",
    ].sort());
    expect(readFileSync(join(BASE, "modules/delegations/upgradeLook.ts"), "utf8")).toMatch(/export const DIALOG = dialogNative\(/);
  });

  it("the guards catch what the review found they missed", async () => {
    expect(ownScrims(`<div className="bg-foreground/30 inset-0 fixed z-[150]" />`)).toHaveLength(1);
    expect(ownScrims(`<div className={\`fixed z-[150] inset-0 bg-black/40 \${x}\`} />`)).toHaveLength(1);
    expect(ownScrims(`<div className="fixed inset-0 z-[47]" />`)).toEqual([]);
    expect(ownNativeDialogs(`<dialog ref={r} onCancel={(e) => { e.preventDefault(); close(); }} className="fixed inset-0 m-auto rounded-2xl">x</dialog>`)).toHaveLength(1);
    expect(ownNativeDialogs(`<dialog ref={r} onCancel={e => close()}>x</dialog>`)).toHaveLength(1);
    expect(ownNativeDialogs(`import { dialogNative } from "../../lib/dialogShell";
const a = <dialog onCancel={e => close()} className={dialogNative({ width: "md" })}>x</dialog>;`)).toEqual([]);
    expect(ownNativeDialogs(`import { DIALOG } from "./upgradeLook";
const a = <dialog className = {DIALOG} />;`)).toEqual([]);
    expect(ownNativeDialogs(`const DIALOG = "rounded-2xl";
const a = <dialog className={DIALOG} />;`)).toHaveLength(1);
    expect(ownNativeDialogs(`import { dialogNative } from "../../lib/dialogShell";
const a = <dialog data-icon={<span className={dialogNative()} />} />;`)).toHaveLength(1);
    expect(ownNativeDialogs(`import { dialogNative } from "../../lib/dialogShell";
const A = (dialogNative: () => string) => <dialog className={dialogNative()} />;`)).toHaveLength(1);
    expect(ownNativeDialogs(`import { DIALOG } from "./upgradeLook";
function A() { const DIALOG = "x"; return <dialog className={DIALOG} />; }`)).toHaveLength(1);
    expect(ownNativeDialogs(`const s = "<dialog>";`)).toEqual([]);
    expect(ownNativeDialogs(`// <dialog className="x">\nconst a = 1;`)).toEqual([]);
  });

  it("an overlay that scrolls its own middle (scroll: false) clips its outer panel", async () => {
    const loose: string[] = [];
    for (const p of files) {
      for (const m of readFileSync(p, "utf8").matchAll(/dialog(?:Panel|Native)\(\{[^\n]*?scroll: false[^\n]*?className: "([^"]*)"/g)) {
        if (!/\boverflow-hidden\b/.test(m[1]!)) loose.push(rel(p));
      }
    }
    expect(loose).toEqual([]);
  });
});
