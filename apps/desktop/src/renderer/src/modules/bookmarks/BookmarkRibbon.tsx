import { useI18n } from "../../i18n";
import { Icon } from "@cutex-desktop/ui-icons";
import { useModulePref } from "../react";
import type { TurnAttachmentProps } from "../slots";
import { openBookmark, useBookmarks } from "./state";

export function BookmarkRibbon({ hostId, sessionId, turnId, where }: TurnAttachmentProps) {
  const { t } = useI18n();
  const [show] = useModulePref<boolean>("bookmarks", "showRibbon", true);
  const record = useBookmarks((s) => s.document.records.find((r) => r.ref.hostId === hostId && r.ref.kind === "turn" && r.ref.params.sessionId === sessionId && r.ref.params.turnId === turnId));
  if (!show || !record) return null;
  // Names the bookmark (its own label may differ from the turn) and what a click does.
  const label = t("bookmarks.ribbon", { title: record.ref.title });
  // A narrow layout has no left gutter: the mark goes inline at the turn's end, a small tag instead of nothing
  // (gallery review 2026-12-05: a bookmarked turn showed no mark at all there).
  if (where === "inline")
    return (
      <div className="my-1 flex" data-bookmark-inline="">
        <button className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-meta/[inherit] text-accent/80 hover:bg-accent/10 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent" title={label} aria-label={label} onClick={() => void openBookmark(record)}>
          <Icon name="bookmark" size="xs" fill="currentColor" className="shrink-0" />
          <span className="truncate">{t("bookmarks.ribbonInline")}</span>
        </button>
      </div>
    );
  return <div className="flex justify-end"><button className="rounded p-1 text-accent/80 hover:bg-accent/10 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent" title={label} aria-label={label} onClick={() => void openBookmark(record)}><Icon name="bookmark" fill="currentColor" /></button></div>;
}
