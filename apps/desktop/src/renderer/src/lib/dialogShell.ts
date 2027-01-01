// One look for modal dialogs (UI audit 2026-12-17 P0-2; docs/ui/dialog.md; 040 §2.1 D: e3, radius 20, a scrim):
// the scrim, the position (10vh from the top, 主管 12-17 by the audit's recommendation), the panel's radius, shadow,
// border and surface, the width steps and the title. `components/DialogShell` draws it for the overlay dialogs; a native
// `<dialog>` (showModal, the top layer) takes `dialogNative()`. Non-component exports only (Fast Refresh).

/** Width steps: sm a confirm / prompt (24rem), md a short form (30rem), lg a list or picker (36rem), xl a table (40rem). */
export const DIALOG_WIDTH = {
  sm: "w-96",
  md: "w-[30rem]",
  lg: "w-[36rem]",
  xl: "w-[40rem]",
} as const;
export type DialogWidth = keyof typeof DIALOG_WIDTH;

/** The panel itself (both kinds): surface, border, radius 20, e3, body text; never wider than the window, never taller than 80vh. */
export const DIALOG_PANEL = "max-h-[80vh] max-w-[calc(100vw-2rem)] rounded-dialog border border-border bg-surface text-ui text-foreground shadow-e3";

/** The default: a panel whose content outgrows 80vh scrolls inside, so the last line and the buttons stay reachable. */
export const DIALOG_SCROLL = "overflow-y-auto";

/** The overlay dialogs' scrim and position: the dialog band (150…, 040 §2.1 layers), 10vh from the top. */
export const DIALOG_SCRIM = "fixed inset-0 flex items-start justify-center bg-black/30 px-4 pt-[10vh]";

/** A native `<dialog>` opened with showModal(): the same panel, 10vh from the top, the same scrim. */
export const DIALOG_NATIVE = `fixed inset-0 mx-auto mt-[10vh] mb-auto h-fit ${DIALOG_PANEL} backdrop:bg-black/30`;

/** The dialog's title (040: 15 px, 600). */
export const DIALOG_TITLE = "text-title";

/** Layers inside the dialog band: a dialog opened over another dialog takes a higher one (040 §2.1 table). */
export type DialogLayer = 150 | 151 | 152 | 154;
export const DIALOG_LAYER: Record<DialogLayer, string> = { 150: "z-[150]", 151: "z-[151]", 152: "z-[152]", 154: "z-[154]" };

// Focus back to where it was (docs/ui/dialog.md; reviews 2026-12-18). Each document keeps its recent focus history and
// the keys held down. A dialog's opener is the last element focused outside that dialog when it opens — a parent
// dialog's button too, so closing a nested dialog returns into its parent, not past it. On close the focus goes back
// when it dropped to the page and the opener is still there; a dialog that handed the focus on (opened a page) keeps
// that. A dialog closed by a key (Enter / Space on its button, Esc) waits for the keys to come up.
// Closing a child window can lose the release. Its bounded fallback restores focus and filters repeats of the closing key.
// One wait per document, the latest close's (review r3): any later focus (the owner moved on, a new dialog opened), a
// newer close, or the window losing the focus drops it, and it holds only the opener, never the closed dialog. A
// modifier whose key-up the page never saw (an OS shortcut) is forgotten at the next event that says it is up.
interface DocFocus {
  history: HTMLElement[];
  keys: Set<string>;
  pending: HTMLElement | null;
  pendingTimer?: ReturnType<typeof setTimeout>;
  blockedRepeats: Set<string>;
  epoch: number;
  moves: number;
}
const HISTORY = 32;
export const CHILD_DIALOG_KEYUP_TIMEOUT_MS = 750;
const ACTIVATION_KEYS = new Set(["Enter", "NumpadEnter", "Space", " ", "Escape"]);
const MODIFIERS: [RegExp, "ctrlKey" | "shiftKey" | "altKey" | "metaKey"][] = [[/^Control/, "ctrlKey"], [/^Shift/, "shiftKey"], [/^Alt/, "altKey"], [/^(Meta|OS)/, "metaKey"]];
const docs = new WeakMap<Document, DocFocus>();

function give(doc: Document, opener: HTMLElement | null): void {
  const now = doc.activeElement;
  if ((!now || now === doc.body || !now.isConnected) && opener?.isConnected) opener.focus();
}

function clearPending(state: DocFocus): void {
  clearTimeout(state.pendingTimer);
  state.pendingTimer = undefined;
  state.pending = null;
}

/** Start following focus in `doc` (the main document at load; each desk / popout document when it is prepared). */
export function trackDialogFocus(doc: Document): DocFocus {
  const known = docs.get(doc);
  if (known) return known;
  const s: DocFocus = { history: [], keys: new Set(), pending: null, blockedRepeats: new Set(), epoch: 0, moves: 0 };
  docs.set(doc, s);
  if (typeof doc.addEventListener !== "function") return s; // a stubbed document (tests without a DOM)
  doc.addEventListener("focusin", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || t.nodeType !== 1 || t === doc.body || t === doc.documentElement || typeof t.focus !== "function") return;
    clearPending(s); // the focus went somewhere: an older wait is out of date
    s.moves++;
    s.history = s.history.filter((el) => el !== t && el.isConnected); // nothing that left the page is kept
    s.history.push(t);
    if (s.history.length > HISTORY) s.history.shift();
  }, true);
  /** A modifier the event says is up while we think it is down lost its key-up: forget it. */
  const prune = (e: KeyboardEvent | MouseEvent) => {
    for (const code of s.keys) for (const [re, flag] of MODIFIERS) if (re.test(code) && !e[flag]) s.keys.delete(code);
  };
  const settle = () => {
    if (s.keys.size || !s.pending) return;
    const opener = s.pending;
    clearPending(s);
    give(doc, opener);
  };
  doc.addEventListener("keydown", (e) => {
    const code = e.code || e.key;
    if (e.repeat && s.blockedRepeats.has(code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    s.blockedRepeats.delete(code);
    s.keys.delete(code);
    prune(e);
    s.keys.add(code);
  }, true);
  doc.addEventListener("keyup", (e) => {
    const code = e.code || e.key;
    s.blockedRepeats.delete(code);
    s.keys.delete(code);
    prune(e);
    settle();
  }, true);
  doc.addEventListener("mousedown", prune, true);
  // A press that ends with no key down and moved the focus nowhere (blank space) settles the wait now, not at some
  // later unrelated key-up (review r4 P3-1). A press on a control moved the focus, which dropped the wait already.
  doc.addEventListener("mouseup", (e) => { prune(e); settle(); }, true);
  doc.defaultView?.addEventListener("blur", () => {
    s.keys.clear();
    clearPending(s);
    s.epoch++;
  });
  return s;
}
if (typeof document !== "undefined") trackDialogFocus(document);

/** The scrim's ref: remembers the opener when the dialog opens, gives focus back when it closes. */
export function dialogReturnFocus(node: HTMLElement | null, sourceOpener?: HTMLElement): ((closingDocument?: Document) => void) | undefined {
  if (!node) return undefined;
  const doc = node.ownerDocument;
  const s = trackDialogFocus(doc);
  const opener = sourceOpener?.isConnected && sourceOpener.ownerDocument === doc && sourceOpener !== doc.body && !node.contains(sourceOpener)
    ? sourceOpener : [...s.history].reverse().find((el) => el.isConnected && !node.contains(el)) ?? null;
  return closingDocument => {
    const epoch = s.epoch;
    const moves = s.moves;
    // A child window can close while the confirm/cancel key is still down. The key-up will reach the owner window.
    const crossedDocument = !!closingDocument && closingDocument !== doc;
    const childKeys = crossedDocument ? [...trackDialogFocus(closingDocument).keys] : [];
    // Decided after the commit: StrictMode (dev) runs this cleanup and the ref again on the same, still attached node
    // when a dialog mounts — acting then took the focus from the dialog back to the opener, where a held Enter's
    // auto-repeat clicked it (hidden Electron, review 2026-12-18 r2). A dialog that really closed is detached by then.
    queueMicrotask(() => {
      if (node.isConnected) return;
      s.history = s.history.filter((el) => el.isConnected); // the closed dialog's nodes are not kept (review r4 P3-3)
      // The window lost the focus, or the focus moved after the close (the caller focused something): leave it there.
      if (epoch !== s.epoch || moves !== s.moves) return;
      if (!opener?.isConnected) return; // closed together with its parent: the parent's close decides
      clearPending(s);
      for (const key of childKeys) s.keys.add(key);
      if (!s.keys.size) { give(doc, opener); return; }
      s.pending = opener;
      if (crossedDocument) {
        const closingKeys = [...s.keys];
        s.pendingTimer = setTimeout(() => {
          for (const key of closingKeys) {
            if (s.keys.delete(key) && ACTIVATION_KEYS.has(key)) s.blockedRepeats.add(key);
          }
          clearPending(s);
          give(doc, opener);
        }, CHILD_DIALOG_KEYUP_TIMEOUT_MS);
      }
    });
  };
}

/**
 * The scrim's props for an overlay dialog (spread on its outer element): the band layer, the position, focus back to
 * the opener on close and, with `onDismiss`, a primary-button press outside the panel cancels (the caller keeps its own
 * busy check). A press on the scrim never moves the focus (else it lands on whatever focusable box is around, and the
 * dialog would not give it back). Esc stays the dialog's own handler.
 */
export function dialogScrim({ layer = 150, onDismiss, className = "" }: { layer?: DialogLayer; onDismiss?: () => void; className?: string } = {}) {
  return {
    className: `${DIALOG_SCRIM} ${DIALOG_LAYER[layer]} ${className}`.trim(),
    "data-dialog-scrim": "",
    ref: dialogReturnFocus,
    onMouseDown: (e: { target: EventTarget; currentTarget: EventTarget; button: number; preventDefault(): void }) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      if (e.button === 0) onDismiss?.();
    },
  };
}

/**
 * A native `<dialog>`'s class: the shared look, a width step (null: its own `w-…` in `className`), its padding / layout.
 * `scroll` (default) lets long content scroll inside; false when the dialog scrolls its own middle part.
 */
export function dialogNative({ width = "sm", scroll = true, className = "" }: { width?: DialogWidth | null; scroll?: boolean; className?: string } = {}): string {
  return `${DIALOG_NATIVE} ${width ? DIALOG_WIDTH[width] : ""} ${scroll ? DIALOG_SCROLL : ""} ${className}`.replace(/\s+/g, " ").trim();
}

/**
 * The panel's class: the shared look, a width step (null: the dialog's own `w-…` in `className`). `scroll` (default)
 * lets long content scroll inside; false when the dialog lays out its own header / footer and scrolls the middle.
 */
export function dialogPanel({ width = "sm", scroll = true, className = "" }: { width?: DialogWidth | null; scroll?: boolean; className?: string } = {}): string {
  return `${DIALOG_PANEL} ${width ? DIALOG_WIDTH[width] : ""} ${scroll ? DIALOG_SCROLL : ""} ${className}`.replace(/\s+/g, " ").trim();
}
