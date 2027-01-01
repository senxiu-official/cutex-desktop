// Right-click on selected agent text (Markdown, and any block wrapped in components/SelectionActions): the modules'
// `ref.action` items for a `selection` ref (the side chat's 解释这段 and 批注追问) above Copy, instead of the native
// Copy menu (main/index.ts installEditMenu). A general feature (owner 2026-11-25), independent of any display setting.
// No agent or no module action → the event is left alone and the native menu
// shows exactly as before. Text whose agent is ambiguous (SelectionSourceScope "copy": a delegation brief the owner
// wrote, a result from another host) gets only 复制. The keyboard opens the same menu: Shift+F10 or the ContextMenu key
// with a selection inside a registered block. Shell file: no module names.
import { createElement, type MouseEvent as ReactMouseEvent } from "react";
import { Copy } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons/table";
import { translate } from "../i18n";
import { services } from "../modules/app";
import type { CutexRef } from "../modules/slots";
import { agentHost, useApp } from "../store";
import { openMenuAt, type MenuEntry } from "./contextMenu";
import { cutexLinkRef, parseCutexLink } from "./cutexLinks";
import { ownerDocumentOf, selectionOf } from "./ownerWindow";
import { quickFind } from "./quickFind";
import { refActionEntries } from "./refActions";
import { REF_MAX_TITLE } from "./refs";
import { knownOr } from "./unknownCode";
import { refAtPoint, selectionRefs, textRefLabel, type TextRef } from "./textRefs";

export const SELECTION_REF_KIND = "selection";
/** A ref param holds ≤ 8000 characters (lib/refs parseRef); longer selections are cut with an ellipsis. */
export const SELECTION_TEXT_MAX = 8000;

export interface SelectionSource {
  hostId: string;
  sessionId: string;
  /** The main timeline: the turn holding the selection (a side chat forks there). */
  turnId?: string | null;
}

/** Whose text a block is: an agent, "copy" (known to be ambiguous: only 复制), or null (no agent: the native menu). */
export type SelectionAttribution = SelectionSource | "copy" | null;

/** `selection`: key `<sessionId>:<time>`; params sessionId, text, turnId?. Built when the menu opens, never stored. */
export function selectionRef(source: SelectionSource, raw: string): CutexRef {
  const trimmed = raw.trim();
  const text = trimmed.length > SELECTION_TEXT_MAX ? `${trimmed.slice(0, SELECTION_TEXT_MAX - 1)}…` : trimmed;
  return {
    hostId: source.hostId,
    kind: SELECTION_REF_KIND,
    key: `${source.sessionId}:${Date.now()}`,
    title: text.replace(/\s+/g, " ").slice(0, REF_MAX_TITLE),
    params: { sessionId: source.sessionId, text, ...(source.turnId ? { turnId: source.turnId } : {}) },
  };
}

/** The selected text when the right-click is on it (inside `root`), else null. */
function selectedText(e: ReactMouseEvent<HTMLElement>): string | null {
  const sel = selectionOf(e.currentTarget);
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  // On the selection: a range touches the clicked node (a selection inside one paragraph touches that paragraph).
  const target = e.target as Node;
  if (![...Array(sel.rangeCount).keys()].some((i) => sel.getRangeAt(i).intersectsNode(target))) return null;
  const text = sel.toString();
  return text.trim() ? text : null;
}

/** Copy through the browser's own command, so the copy hooks (lib/mathCopy, contentSelection) still run. */
function editEntries(doc: Document): MenuEntry[] {
  return [{ label: translate("menu.copy"), icon: createElement(Copy, { size: 14 }), onSelect: () => void doc.execCommand("copy") }];
}

/** The menu for `text` of `from`: the module actions + Copy; only Copy when ambiguous; null = leave it native. */
function selectionEntries(from: SelectionAttribution, text: string, doc: Document): MenuEntry[] | null {
  if (!from) return null;
  if (from === "copy") return editEntries(doc);
  const actions = refActionEntries(selectionRef(from, text));
  return actions.length ? [...actions, "separator", ...editEntries(doc)] : null;
}

/** The text node and offset under the pointer (null: not over text). */
function pointText(doc: Document, x: number, y: number): { text: string; offset: number } | null {
  const d = doc as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
  const pos = d.caretPositionFromPoint?.(x, y) ?? null;
  const range = pos ? null : (doc.caretRangeFromPoint?.(x, y) ?? null);
  const node = pos?.offsetNode ?? range?.startContainer ?? null;
  const offset = pos?.offset ?? range?.startOffset ?? 0;
  return node && node.nodeType === 3 && node.textContent ? { text: node.textContent, offset } : null;
}

/** Opens one reference: an artifact through the window search (its lookup and open), another link as a link chip does. */
function openTextRef(ref: TextRef, from: SelectionAttribution, doc: Document): void {
  if (ref.kind === "artifact") {
    if (!quickFind(ref.query, { openWhenFound: true, ...(doc.defaultView ? { view: doc.defaultView } : {}) })) useApp.getState().notify(translate("gutter.unavailable", { reason: translate("gutter.reason.module-off") }), "error");
    return;
  }
  const target = parseCutexLink(ref.href);
  if (!target) return;
  const hostId = from && from !== "copy" ? from.hostId : agentHost(useApp.getState());
  void services.refs.open(cutexLinkRef(hostId, target, "")).then((r) => {
    if (r.status === "opened") return;
    const reason = r.status === "stale" ? translate("gutter.reason.stale") : knownOr(translate, "gutter.reason", r.reason, "gutter.reason.unknown");
    useApp.getState().notify(translate("gutter.unavailable", { reason }), "error");
  });
}

/** 「打开成果 …」 / 「打开 cutex:…」 rows for the references found (lib/textRefs). */
function textRefEntries(refs: readonly TextRef[], from: SelectionAttribution, doc: Document): MenuEntry[] {
  return refs.map((ref) => ({
    label: ref.kind === "artifact" ? translate("menu.openArtifactRef", { ref: textRefLabel(ref) }) : translate("menu.openCutexLink", { link: textRefLabel(ref) }),
    icon: createElement(ref.kind === "artifact" ? ICONS.artifact : ICONS.linked, { size: 14 }),
    onSelect: () => openTextRef(ref, from, doc),
  }));
}

/**
 * `onContextMenu` for a Markdown body. `source()` names the agent the text belongs to (null = none: native menu).
 * A reference written as text (an artifact link or `af-` ID, another cutex link) in the selection, or under the
 * pointer when nothing is selected, adds 「打开成果 …」 / 「打开 …」 first (owner 2026-12-14). `paths`: the path rows for this
 * right-click (lib/pathMenu), above everything; on their own (nothing selected, no reference) they open no menu here.
 * Returns whether it opened a menu.
 */
export function selectionContextMenu(e: ReactMouseEvent<HTMLElement>, source: () => SelectionAttribution, paths: MenuEntry[] = []): boolean {
  const text = selectedText(e);
  const doc = ownerDocumentOf(e.currentTarget);
  const point = text ? null : pointText(doc, e.clientX, e.clientY);
  const under = point ? refAtPoint(point.text, point.offset) : null;
  const refs = text ? selectionRefs(text) : under ? [under] : [];
  if (!text && !refs.length) return false;
  const from = source();
  const opens = textRefEntries(refs, from, doc);
  const rest = text ? (selectionEntries(from, text, doc) ?? (opens.length || paths.length ? editEntries(doc) : null)) : [{ label: translate("menu.copyRef"), icon: createElement(Copy, { size: 14 }), onSelect: () => void doc.defaultView?.navigator.clipboard.writeText(point!.text.slice(under!.start, under!.end)) }];
  if (!rest) return false;
  // A path written as text (lib/pathMenu): its 打开 / 在文件夹中显示 / 复制路径 first.
  const entries: MenuEntry[] = [paths, opens, rest].filter((part) => part.length).flatMap((part, i) => (i ? ["separator" as const, ...part] : part));
  e.preventDefault();
  e.stopPropagation();
  openMenuAt(e.clientX, e.clientY, entries, { doc });
  return true;
}

// ---- the keyboard (Shift+F10 / ContextMenu key) ----

type Resolver = (target: HTMLElement) => SelectionAttribution;
const roots = new WeakMap<Element, Resolver>();
const keyed = new WeakSet<Document>();
/** A keyboard open just happened: the contextmenu event Chromium sends after the key is swallowed (no native menu on top). */
let keyOpenedAt = 0;

/** A block whose selection gets the menu (Markdown, SelectionActions): also reachable from the keyboard. */
export function registerSelectionRoot(el: HTMLElement, resolve: Resolver): () => void {
  roots.set(el, resolve);
  const doc = el.ownerDocument;
  if (!keyed.has(doc)) {
    keyed.add(doc);
    doc.addEventListener("keydown", (e) => {
      if (!(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey))) return;
      if (openSelectionMenuFromKeyboard(doc)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
    doc.addEventListener("contextmenu", (e) => {
      if (Date.now() - keyOpenedAt < 500) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
  }
  return () => {
    if (roots.get(el) === resolve) roots.delete(el);
  };
}

/** The innermost registered block holding `node`. */
function rootOf(node: Node | null): HTMLElement | null {
  for (let el = node && node.nodeType === 1 ? (node as HTMLElement) : (node?.parentElement ?? null); el; el = el.parentElement) if (roots.has(el)) return el;
  return null;
}

/** Opens the selection menu under the current selection (both ends in one registered block). Returns whether it did. */
export function openSelectionMenuFromKeyboard(doc: Document = document): boolean {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const root = rootOf(sel.anchorNode);
  if (!root || rootOf(sel.focusNode) !== root) return false;
  const text = sel.toString();
  if (!text.trim()) return false;
  const anchor = sel.anchorNode!.nodeType === 1 ? (sel.anchorNode as HTMLElement) : sel.anchorNode!.parentElement!;
  const from = roots.get(root)!(anchor);
  const opens = textRefEntries(selectionRefs(text), from, doc);
  const base = selectionEntries(from, text, doc) ?? (opens.length ? editEntries(doc) : null);
  if (!base) return false;
  const entries: MenuEntry[] = opens.length ? [...opens, "separator", ...base] : base;
  // Under the selection (its last range); the block itself when the range has no box.
  const range = sel.getRangeAt(sel.rangeCount - 1);
  const box = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null;
  const rect = box && (box.width || box.height) ? box : root.getBoundingClientRect();
  keyOpenedAt = Date.now();
  openMenuAt(rect.left, rect.bottom, entries, { doc });
  return true;
}
