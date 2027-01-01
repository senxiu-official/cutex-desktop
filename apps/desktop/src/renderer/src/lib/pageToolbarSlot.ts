// The fixed toolbar row of a page column (components/Page PageBody): above the scroller, so a page's filters / status /
// search stay in view while its list scrolls (owner 2026-12-31, scroll audit sticky-header-audit). A page puts its row
// there with <PageToolbar fixed> or <PageFixed>. `undefined`: no PageBody around (the row renders in place); `null`: the
// PageBody's row is not mounted yet (nothing renders for that one frame, so the row is not built twice).
import { createContext } from "react";

export const PageToolbarSlotContext = createContext<HTMLElement | null | undefined>(undefined);
