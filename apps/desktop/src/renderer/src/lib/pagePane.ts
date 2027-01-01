// The Shelf pane a page is drawn in (lib/paneKinds PageBody), for a page that acts on its own pane: null on the main
// page. Shelf close audit 2026-12-21: the old 委托树 link page opens its target and closes itself instead of
// leaving an empty tab behind.
import { createContext, useContext } from "react";

export const PagePaneContext = createContext<string | null>(null);

/** The side instance id of the pane this page is drawn in; null when it is the main page. */
export function usePagePane(): string | null {
  return useContext(PagePaneContext);
}
