// 「今日」 in a portrait / narrow window (owner 2026-11-27): a band over the top of an assistant's conversation, folded
// into one line (待你确认 / 在办 counts) that opens the compact view. `conversation.overlay`, mounted for every agent,
// so this file stays small and loads the view only when the band is opened.
import { useEffect } from "react";
import { CalendarCheck, ChevronDown, ChevronUp } from "lucide-react";
import { CountBadge } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { useConvHost } from "../../lib/conversationScope";
import { lazyPage } from "../../lib/lazyPage";
import { useOwnerWindow } from "../../lib/ownerContext";
import { requestGroup } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";
import type { OverlayLayout } from "../slots";
import { setBandOpen, useBandOpen, useBandWindow, useTodayPaneShown } from "./todayModel";

const ShelfTodayFor = lazyPage(() => import("./TodayShelf").then((m) => m.ShelfTodayFor));
const openFullShelf = () => void import("./shelfModel").then((m) => m.openShelf("today"));

/** `conversation.overlay`: 今日 folded into a line over an assistant's conversation when the window is portrait / narrow. */
export function TodayBand({ sessionId, reserve }: { sessionId: string; reserve(layout: OverlayLayout | null): void }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const win = useOwnerWindow();
  const narrow = useBandWindow(win);
  const assistant = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.sessionId === sessionId) ?? null);
  const counts = usePa((s) => {
    const list = assistant ? s.byHost[hostId]?.requests[assistant.id] ?? [] : [];
    return `${list.filter((r) => requestGroup(r.state) === "decide").length}/${list.filter((r) => requestGroup(r.state) === "open").length}`;
  });
  const open = useBandOpen();
  // A 今日 pane already on screen (the window kept its right view): no band.
  const paneShown = useTodayPaneShown();
  const shown = narrow && !!assistant && !paneShown;
  useEffect(() => {
    reserve(shown ? { anchor: "top", overColumn: true } : null);
    return () => reserve(null);
  }, [shown, reserve]);
  if (!shown || !assistant) return null;
  const [decide, inFlight] = counts.split("/").map(Number);
  // The folded line names what waits (a count badge, like the Rail) and opens the 今日 tab with
  // its quick-add bar in a fixed-height body; 完整视图 opens the Shelf (stacked under the conversation in portrait).
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-[5] flex justify-center px-3" data-pa-today-band={open ? "open" : "closed"}>
      <div className="pointer-events-auto w-full max-w-[44rem] overflow-hidden rounded-xl border border-border bg-surface/95 shadow-md backdrop-blur">
        <div className="flex min-w-0 items-center gap-2 px-3 py-1.5">
          <button type="button" className="press flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setBandOpen(!open)} aria-expanded={open} data-pa-today-band-toggle="">
            <CalendarCheck size={13} className="shrink-0 text-subtle" aria-hidden />
            <span className="text-ui/[inherit] font-semibold">{t("personal-assistants.todayView.title")}</span>
            {decide ? (
              <span className="inline-flex items-center gap-1 text-caption/[inherit] font-medium text-attention"><CountBadge count={decide} tone="attention" />{t("personal-assistants.todayView.decide")}</span>
            ) : (
              <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.shelf.quiet")}</span>
            )}
            {inFlight ? <span className="text-caption/[inherit] text-subtle">· {t("personal-assistants.todayView.bandOpen", { n: inFlight })}</span> : null}
            <span className="flex-1" />
            {open ? <ChevronUp size={14} className="text-subtle" aria-hidden /> : <ChevronDown size={14} className="text-subtle" aria-hidden />}
          </button>
          {open && (
            <button type="button" className="press shrink-0 rounded-sm text-caption/[inherit] text-accent hover:underline" onClick={openFullShelf} data-pa-band-full="">
              {t("personal-assistants.shelf.bandFull")}
            </button>
          )}
        </div>
        {open && (
          <div className="h-[min(60vh,34rem)] border-t border-border" data-pa-today-band-body="">
            <ShelfTodayFor hostId={hostId} assistant={assistant} />
          </div>
        )}
      </div>
    </div>
  );
}
