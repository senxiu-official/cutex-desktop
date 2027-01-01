// Window caption parts shared by the title bar and the desk windows' bars: Windows and Linux get buttons the app draws
// (owner 2026-12-02: a capsule like the window bar's other groups, right of the Shelf group with the same gap and the
// same edge margin as the left group — docs/design/029); macOS keeps the traffic lights on the left (callers pad by 76 px).
import { Copy, Minus, Square, X } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../bridge";
import { useI18n } from "../i18n";
import { TITLEBAR_HEIGHT } from "../../../shared/ipc";
import { getAppearance } from "../lib/appearance";
import { setPopoutOnTop, useWindowState } from "../lib/windowState";
import { BAR_ICON, btnShape, PRESS_ICON } from "./Button";

const win = bridge.window;

// The window bar's icon button (components/Button BAR_ICON: 28 px, 16 px icon, 2 px apart), as the Shelf group beside it.
const BUTTON = `${btnShape({ icon: true })} text-muted`;
const PLAIN = "hover:bg-hover hover:text-foreground";

/**
 * — □ × in a capsule of the window bar (`.titlebar-capsule`: on the desktop it is frosted and takes the tone of the
 * cover under it like the other groups; elsewhere it is the bar's plain group). □ shows the restore icon while the
 * window is maximised; nothing in full screen. Double-clicking the bar's empty part maximises / restores (the OS does
 * it on the drag region). `deskId`: a desk window's buttons (main checks the desk and acts on that window).
 */
export function WindowButtons({ deskId }: { deskId?: string } = {}) {
  const { t } = useI18n();
  const state = useWindowState(deskId);
  if (!win || win.nativeControls !== null || state.fullscreen) return null;
  const size = state.maximized ? t("window.restore") : t("window.maximize");
  // Drawn buttons have no native names: each says what it does (aria-label + the app's tip).
  return (
    <div role="group" aria-label={t("window.controls")} data-window-bar="caption" className="titlebar-capsule ml-2 flex h-8 shrink-0 items-center gap-0.5 px-1 [app-region:no-drag]">
      <button type="button" aria-label={t("window.minimize")} data-tip={t("window.minimize")} data-window-button="minimize" onClick={() => void win.control("minimize", deskId)} className={`${PRESS_ICON} ${BUTTON} ${PLAIN}`}>
        <Minus size={BAR_ICON} />
      </button>
      <button type="button" aria-label={size} data-tip={size} data-window-button={state.maximized ? "restore" : "maximize"} onClick={() => void win.control("toggleMaximize", deskId)} className={`${PRESS_ICON} ${BUTTON} ${PLAIN}`}>
        {state.maximized ? <Copy size={BAR_ICON - 2} className="-scale-x-100" /> : <Square size={BAR_ICON - 3} />}
      </button>
      <button type="button" aria-label={t("window.close")} data-tip={t("window.close")} data-window-button="close" onClick={() => void win.control("close", deskId)} className={`press-solid ${BUTTON} hover:bg-danger-solid hover:text-white active:bg-danger-solid active:text-white`}>
        <X size={BAR_ICON} />
      </button>
    </div>
  );
}

/**
 * 置顶 for a message popout (owner 2026-12-14), left of its window buttons: a
 * bar icon — the pin, accent-filled and pressed while the window stays on top. A toggle for screen readers
 * (aria-pressed) with the action as its name and tip (置顶 / 取消置顶); Enter / Space as any button. Nothing in full
 * screen, or where main cannot pin (Linux Wayland, older preload or main: no onTop in the window state).
 */
export function PinOnTopButton({ deskId }: { deskId: string }) {
  const { t } = useI18n();
  const state = useWindowState(deskId);
  // Main says onTop only where a popout can be pinned (not Linux Wayland; not an older main).
  if (!win?.desk?.setOnTop || state.fullscreen || state.onTop === undefined) return null;
  const on = state.onTop === true;
  const label = on ? t("window.unpinOnTop") : t("window.pinOnTop");
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      data-tip={label}
      data-window-button="pin"
      data-on-top={on ? "" : undefined}
      onClick={() => void setPopoutOnTop(deskId, !on)}
      className={`${PRESS_ICON} ${btnShape({ icon: true })} [app-region:no-drag] ${on ? "bg-accent/20 text-accent hover:bg-accent/25" : `text-muted ${PLAIN}`}`}
    >
      <Icon name="pin" size="md" className={on ? "fill-current" : undefined} />
    </button>
  );
}

/**
 * The top band a full-window overlay (the enlarged image) leaves to the window's own buttons (owner 2026-11-28: the
 * viewer's × sat on the window's ×). Where the OS draws them over the page — macOS' traffic lights on the left (and
 * Windows' caption overlay, "right", until 2026-12-02) — it is the window bar's height (TITLEBAR_HEIGHT), maximised or
 * not. Windows / Linux (null): the drawn buttons are page content the overlay covers, so 0.
 * In CSS px: main's band is TITLEBAR_HEIGHT device-independent px, the page is zoomed by the app's 缩放 (`zoom`, 1 =
 * 100 %): at 80 % the band is 50 CSS px — 40 left the viewer's × under the window's × (owner 2026-11-28).
 */
export function captionBand(controls: "right" | "left" | null | undefined = bridge.window?.nativeControls, zoom = getAppearance().zoom / 100): number {
  return controls ? Math.ceil(TITLEBAR_HEIGHT / (zoom > 0 ? zoom : 1)) : 0;
}
