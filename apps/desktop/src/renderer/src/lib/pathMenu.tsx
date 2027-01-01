// 「打开」「在文件夹中显示」「复制路径」 for a path an agent wrote as text (owner 2026-12-16: a path in inline code could
// not be opened). Recognised only on right-click (lib/pathText), never by scanning messages. The rows show at once;
// nothing about the path is asked before a row is chosen: then the path is resolved against the conversation's working
// directory and host, the daemon says whether it is there (local and remote hosts alike, AGENTS.md principle 2), and a
// path that is not there says why (e.g. it is in another worktree). A path that is already a Markdown link keeps its
// own chip and menu (components/Markdown FileChip stops the event first).
// The rows go above the menu the right-click opens anyway (the message's, through lib/menuTargets); with no such menu,
// a menu with just them opens (the document listener below).
import { useCallback, useContext } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { translate } from "../i18n";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import { convHostOf, convSessionOf, useConvScope, type ConversationScopeValue } from "./conversationScope";
import { openMenuAt, type MenuEntry } from "./contextMenu";
import { canRevealLocal, performFilePathAction, revealFileLabel } from "./fileActions";
import { fileMenu } from "./fileMenu";
import { loadHostHome } from "./hostHome";
import { MarkdownOpenSource } from "./markdownOpenSource";
import { copyText } from "./menus";
import { registerTargetMenuEntries } from "./menuTargets";
import { isElement, selectionOf } from "./ownerWindow";
import { isPathMissingError } from "./pathKind";
import { pathInText, wordAt, type PathText } from "./pathText";
import { selectionRefs } from "./textRefs";
import { authoredFile } from "./authoredFile";
import { revealInTree, type OpenSource } from "./sideOpen";
import { HOST_FILE_READ_FEATURE, workspaceOf, type AgentWorkspace, type FileRef } from "./workspace";

/** What a Markdown body knows about where its paths live (read when the owner right-clicks, not while rendering). */
export interface PathPlace {
  conv: ConversationScopeValue | null;
  source: OpenSource | undefined;
  /** Relative paths have a base here (false: an artifact read on its own). */
  relative: boolean;
}

/** The place for the Markdown body this is called in (only contexts: nothing is subscribed per message). */
export function usePathPlace(relative: boolean): () => PathPlace {
  const conv = useConvScope();
  const source = useContext(MarkdownOpenSource);
  return useCallback(() => ({ conv, source, relative }), [conv, source, relative]);
}

interface Resolved {
  hostId: string;
  hostLabel: string;
  root: string | null;
  ref: FileRef | null;
}

function hostOf(place: PathPlace): { hostId: string; sessionId: string | null } {
  const s = useApp.getState();
  return place.source ? { hostId: place.source.hostId, sessionId: place.source.sessionId } : { hostId: convHostOf(place.conv, s), sessionId: convSessionOf(place.conv, s) };
}

type Located = Resolved & { scope: AgentWorkspace["scope"]; source: OpenSource; target: ReturnType<typeof authoredFile> };

/** Written relative to the working directory (not a drive, root, UNC or `~` path). */
export function isRelative(path: string): boolean {
  return !/^(?:[a-zA-Z]:[\\/]|[\\/]|~(?=$|[\\/]))/.test(path);
}

async function resolve(found: PathText, place: PathPlace): Promise<Located> {
  const s = useApp.getState();
  const { hostId, sessionId } = hostOf(place);
  const { scope, root } = workspaceOf(sidebarOf(s, hostId), sessionId);
  const host = s.hosts?.hosts.find((h) => h.id === hostId);
  const home = /^~(?=$|[\\/])/.test(found.path) ? await loadHostHome(hostId) : null;
  const source = { hostId, sessionId };
  const hostRead = featuresOf(s, hostId).has(HOST_FILE_READ_FEATURE);
  const target = authoredFile(found.line ? `${found.path}:${found.line}` : found.path, { root, scope, source, hostRead, platform: host?.platform }, home);
  return { hostId, hostLabel: host?.label ?? hostId, root, ref: target?.ref ?? null, scope, source, target };
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const notify = (text: string, tone: "info" | "error" = "info") => useApp.getState().notify(text, tone);

/** Give a useful worktree hint on missing relative paths. Host paths are handled by the preview. */
async function check(found: PathText, r: Located): Promise<boolean> {
  if (!r.scope || !r.ref?.rel) return false;
  try {
    await hostApi(r.hostId).fsDir(r.scope, r.ref.rel);
    return true;
  } catch (error) {
    if (/(?:^|[^a-z_])not_a_directory\b/.test(reasonOf(error))) return true;
    const path = r.ref.abs ?? found.path;
    if (isPathMissingError(error)) {
      notify(isRelative(found.path) && r.root ? translate("pathMenu.missingInWorkdir", { path: found.path, host: r.hostLabel }) : translate("pathMenu.missingOnHost", { path, host: r.hostLabel }), "error");
    } else {
      notify(translate("pathMenu.cannotCheck", { path, reason: reasonOf(error) }), "error");
    }
    return false;
  }
}

async function open(found: PathText, place: PathPlace): Promise<void> {
  const r = await resolve(found, place);
  if (r.target?.rel && !(await check(found, r))) return;
  if (!r.target) return void notify(translate("menu.filePathIncomplete", { path: found.path }));
  await r.target.open();
}

async function reveal(found: PathText, place: PathPlace): Promise<void> {
  const r = await resolve(found, place);
  const ref = r.ref;
  // This machine: the system file manager, folder or file alike.
  if (ref?.abs && canRevealLocal({ hostId: r.hostId, path: ref.abs })) {
    try {
      await performFilePathAction(r.hostId, ref.abs, "reveal");
    } catch (error) {
      notify(translate("pathMenu.cannotCheck", { path: ref.abs, reason: reasonOf(error) }), "error");
    }
    return;
  }
  // Another host: the 文件 tree, which shows the working directory only.
  if (ref?.rel != null && r.scope) {
    if (await check(found, r)) revealInTree(ref.rel, r.source);
    return;
  }
  notify(translate("workspace.revealOutside"));
}

async function copy(found: PathText, place: PathPlace): Promise<void> {
  const r = await resolve(found, place).catch(() => null);
  const full = r?.ref?.abs ?? found.path;
  const line = found.line ?? r?.ref?.line ?? null;
  copyText(line ? `${full}:${line}` : full);
}

/** The three rows for `found` (labels only: nothing is resolved until one is chosen). */
export function pathMenuEntries(found: PathText, place: PathPlace): MenuEntry[] {
  const { hostId } = hostOf(place);
  const local = hostId === LOCAL_HOST_ID;
  const show = () => void reveal(found, place);
  return fileMenu({
    preview: () => void open(found, place),
    previewInfo: found.line ? `${found.path}:${found.line}` : found.path,
    revealTree: local ? undefined : show,
    system: [local && { label: revealFileLabel(), icon: <Icon name="folderOpen" size="sm" />, onSelect: show }],
    copies: [{ label: translate(found.line ? "menu.copyPathLine" : "menu.copyPath"), onSelect: () => void copy(found, place) }],
  }, translate);
}

// ---- what the right-click is on ----

/** The text node and offset under the pointer (null: not over text). */
function caretAt(doc: Document, x: number, y: number): { node: Text; offset: number } | null {
  const d = doc as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
  const pos = d.caretPositionFromPoint?.(x, y) ?? null;
  const range = pos ? null : (doc.caretRangeFromPoint?.(x, y) ?? null);
  const node = pos?.offsetNode ?? range?.startContainer ?? null;
  const offset = pos?.offset ?? range?.startOffset ?? 0;
  return node && node.nodeType === 3 ? { node: node as Text, offset } : null;
}

/** `node`'s text joined with its neighbours inside `container` (a code line split into highlighted tokens, a paragraph). */
function textAround(container: Element, node: Text, offset: number): { text: string; offset: number } {
  const walker = container.ownerDocument.createTreeWalker(container, 4 /* NodeFilter.SHOW_TEXT */);
  let text = "";
  let at = -1;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n === node) at = text.length + offset;
    text += n.textContent ?? "";
  }
  return { text, offset: at < 0 ? 0 : at };
}

/** The block a word under the pointer is read from: a code block's line, else the nearest paragraph-like block. */
function containerOf(node: Text, root: Element): Element {
  const parent = node.parentElement ?? root;
  const pre = parent.closest("pre");
  if (pre && root.contains(pre)) {
    // A highlighted block: each line is a child of its `code`; a plain one is one text node.
    let line: Element = parent;
    while (line.parentElement && line.parentElement.tagName !== "CODE" && line.parentElement !== pre) line = line.parentElement;
    return line.parentElement ? line : pre;
  }
  return parent.closest("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote") ?? parent;
}

/**
 * The path a right-click at (x, y) on `target` inside `root` is on: the selection when it reads as one; an inline code
 * span's whole text; else the word under the pointer (a code block's or a paragraph's). Links are left to their own menu.
 */
export function pathAtPoint(target: EventTarget | null, root: Element, x: number, y: number): PathText | null {
  if (!isElement(target) || target.closest("a")) return null;
  const sel = selectionOf(target);
  const selected = sel && !sel.isCollapsed && sel.containsNode(target, true) ? sel.toString() : "";
  if (selected.trim()) return pathInText(selected, !!target.closest("code"));
  const code = target.closest("code");
  if (code && !code.closest("pre") && root.contains(code)) return pathInText(code.textContent ?? "", true);
  const caret = caretAt(target.ownerDocument, x, y);
  if (!caret || !root.contains(caret.node)) return null;
  const around = textAround(containerOf(caret.node, root), caret.node, caret.offset);
  return pathInText(wordAt(around.text, around.offset), !!caret.node.parentElement?.closest("code"));
}

// ---- above the menu the right-click opens anyway ----

/** The rows of the right-click under way (set by the Markdown body, taken by the menu that opens for this target). */
let pending: { target: Element; entries: MenuEntry[]; at: number } | null = null;

registerTargetMenuEntries((target) => {
  if (!pending || pending.target !== target || Date.now() - pending.at > 1000) return [];
  const { entries } = pending;
  pending = null;
  return entries;
});

const listening = new WeakSet<Document>();

/** After the views' handlers: no menu took the rows (a Markdown body outside any message), so they open alone. */
function leftOver(event: MouseEvent): void {
  const left = pending;
  pending = null;
  if (!left || event.defaultPrevented || event.target !== left.target) return;
  event.preventDefault();
  openMenuAt(event.clientX, event.clientY, left.entries, { doc: left.target.ownerDocument });
}

/** Offer `entries` for this right-click: above the menu that opens for it, else alone. */
export function offerPathEntries(target: Element, entries: MenuEntry[]): void {
  pending = { target, entries, at: Date.now() };
  const doc = target.ownerDocument;
  if (!listening.has(doc)) {
    listening.add(doc);
    doc.addEventListener("contextmenu", leftOver);
  }
}

/** The rows for a right-click inside the Markdown body `root` (none when it is not on a path). */
export function pathEntriesAt(event: { target: EventTarget | null; clientX: number; clientY: number }, root: Element, place: PathPlace): MenuEntry[] {
  const found = pathAtPoint(event.target, root, event.clientX, event.clientY);
  if (!found || (!place.relative && isRelative(found.path))) return [];
  // An artifact ID or cutex link in it (`artifacts/af-…`): the reference rows of lib/selectionMenu open it, not a path.
  if (selectionRefs(found.path).length) return [];
  return pathMenuEntries(found, place);
}
