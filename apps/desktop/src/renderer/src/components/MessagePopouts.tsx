// 在浮窗中打开 (module message-popout, lib/messagePopout): each popout window's content, drawn here in this window's React
// tree through a portal into the popout's document (as components/DeskWindows draws desks). The message is the
// conversation's own row (components/Timeline PoppedMessage) in the agent's Markdown scope, so file links, artifacts,
// agent chips and the bubble skin read and act as in the conversation. Those act on the main window (no DeskContext
// here): following one brings the main window to the front.
import { APP_NAME } from "../../../shared/brand";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { usePopouts, focusMainWindow, type PopoutRecord } from "../lib/messagePopout";
import { useMessagePopoutOn } from "../lib/messagePopoutView";
import { OwnerDocumentContext } from "../lib/ownerContext";
import { viewRow } from "../lib/viewHost";
import { isElement } from "../lib/ownerWindow";
import { useApp } from "../store";
import { useI18n } from "../i18n";
import { bridge } from "../bridge";
import { AgentMarkdownScope } from "./AgentMarkdownScope";
import { PoppedMessage } from "./Timeline";
import { useRetainedView } from "./PaneHost";
import { PinOnTopButton, WindowButtons } from "./WindowControls";

export function MessagePopouts() {
  const popouts = usePopouts((s) => s.popouts);
  // The module turned off: open popouts close (their record goes with main's `closed`).
  const on = useMessagePopoutOn();
  useEffect(() => {
    if (!on) for (const p of usePopouts.getState().popouts) p.handle.win.close();
  }, [on]);
  return <>{popouts.map((p) => createPortal(<PopoutFrame popout={p} />, p.handle.root, p.deskId))}</>;
}

/** What following a link or chip in a popout does in the main window: these targets (not a copy / fold / menu). */
const NAVIGATES = 'a[href]:not([href^="http:"]):not([href^="https:"]):not([href^="mailto:"]), [role="link"]';

function PopoutFrame({ popout }: { popout: PopoutRecord }) {
  const { t } = useI18n();
  const { hostId, sessionId, itemId, role } = popout.target;
  // The agent's view stays loaded while its message is shown here (the main window may show another agent).
  useRetainedView(hostId, sessionId);
  const name = useApp((s) => viewRow(s, hostId, sessionId)?.displayName ?? sessionId);
  const title = role === "user" ? t("message-popout.titleUser", { name }) : t("message-popout.titleAgent", { name });
  const doc = popout.handle.root.ownerDocument;
  useEffect(() => {
    doc.title = `${title} · ${APP_NAME}`;
  }, [doc, title]);
  // Another message in a reused popout: from its top.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [popout.shown]);
  return (
    <OwnerDocumentContext.Provider value={doc}>
      <div data-message-popout={popout.deskId} className="flex h-full flex-col bg-background text-foreground">
        <div data-desk-bar="" className="flex h-9 shrink-0 items-stretch select-none [app-region:drag]">
          {bridge.window?.nativeControls === "left" && <div className="w-[76px] shrink-0" />}
          <div className="flex min-w-0 flex-1 items-center px-3 text-xs text-muted">
            <span className="truncate" data-popout-title="">{title}</span>
          </div>
          <div className="flex shrink-0 items-center pr-2">
            <PinOnTopButton deskId={popout.deskId} />
            <WindowButtons deskId={popout.deskId} />
          </div>
        </div>
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto px-5 pb-5"
          onClickCapture={(e) => {
            if (isElement(e.target) && e.target.closest(NAVIGATES)) setTimeout(focusMainWindow, 0);
          }}
        >
          <div className="mx-auto max-w-3xl">
            <AgentMarkdownScope paneId={`popout:${popout.deskId}`} hostId={hostId} sessionId={sessionId}>
              <PoppedMessage sessionId={sessionId} itemId={itemId} missing={<p className="mt-6 text-sm text-muted" data-popout-missing="">{t("message-popout.missing")}</p>} />
            </AgentMarkdownScope>
          </div>
        </div>
      </div>
    </OwnerDocumentContext.Provider>
  );
}
