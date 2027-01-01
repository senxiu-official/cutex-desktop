// Focus bookkeeping for a legacy webview: main can return focus after an agent click.

export const BROWSER_FOCUS_RETURN = "data-browser-focus-return";
interface FocusElement { setAttribute?(name: string, value: string): void; removeAttribute?(name: string): void; getAttribute?(name: string): string | null }
interface BrowserCaptureDocument extends EventTarget {
  readonly activeElement: unknown; readonly body?: unknown;
  querySelectorAll?(selector: string): ArrayLike<FocusElement>;
}

/**
 * Remember (as an attribute main's fixed restore script can find) the owner's last focus outside
 * this guest. Updated whenever focus moves; never moves focus itself, so an owner click into the
 * page keeps it there.
 */
export function trackBrowserFocusReturn(guest: EventTarget, doc: BrowserCaptureDocument, guestId: string): () => void {
  let marked: FocusElement | null = null;
  const mark = (element: unknown) => {
    if (!element || element === guest || element === doc.body) return;
    const candidate = element as FocusElement;
    if (typeof candidate.setAttribute !== "function") return;
    if (marked && marked !== candidate) marked.removeAttribute?.(BROWSER_FOCUS_RETURN);
    candidate.setAttribute(BROWSER_FOCUS_RETURN, guestId);
    marked = candidate;
  };
  const focusin = (event: Event) => {
    const target = (event as FocusEvent).target;
    if (target === guest) mark((event as FocusEvent).relatedTarget);
    else mark(target);
  };
  const cleanup = () => {
    doc.removeEventListener("focusin", focusin, true);
    if (marked?.getAttribute?.(BROWSER_FOCUS_RETURN) === guestId) marked.removeAttribute?.(BROWSER_FOCUS_RETURN);
    marked = null;
  };
  try {
    mark(doc.activeElement);
    doc.addEventListener("focusin", focusin, true);
  } catch (error) { cleanup(); throw error; }
  return cleanup;
}
