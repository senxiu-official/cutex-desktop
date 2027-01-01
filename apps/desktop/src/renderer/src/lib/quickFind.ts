// A reference found in rendered text (the selection menu's 「打开成果」, lib/textRefs) handed to the window's search:
// it opens with the reference typed in and opens it once the hosts found exactly one, else it shows why — the same
// lookup and open as typing it into Ctrl+K. The required search module registers the handler on activation.
// Shell file: no module names.

export interface QuickFindOptions {
  /** Open the one result as soon as it is found. */
  openWhenFound: boolean;
  /** The app window the request came from. */
  view?: Window;
}

type Handler = (query: string, opts: QuickFindOptions) => void;
let handler: Handler | null = null;

/** Registers the search's handler; the returned function removes it. */
export function setQuickFindHandler(next: Handler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

/** Whether a search can take a query now. */
export const quickFindAvailable = (): boolean => handler !== null;

/** Opens the search with `query`; false when there is none. */
export function quickFind(query: string, opts: QuickFindOptions): boolean {
  if (!handler) return false;
  handler(query, opts);
  return true;
}
