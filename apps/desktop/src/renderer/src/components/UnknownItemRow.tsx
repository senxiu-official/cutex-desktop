// A timeline item of a type this app does not know (a newer host, lib/timeline KNOWN_ITEM_TYPES): never dropped. The
// row says 「未知条目（type）」 and opens to the item's raw JSON (owner 2026-12-06: the owner helps debug).
import { useState } from "react";
import { ICON_SIZE, ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import type { RawItem } from "../lib/timeline";
import { withCode } from "../lib/unknownCode";
import { SelectionActions } from "./SelectionActions";

export function UnknownItemRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const Icon = ICONS.question;
  return (
    <div data-unknown-item={item.type} className="my-1 min-w-0 text-caption/[inherit] text-muted">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 items-center gap-1.5 hover:text-foreground">
        <Icon size={ICON_SIZE.sm} className="shrink-0 text-subtle" />
        <span className="truncate">{withCode(t, t("timeline.unknownItem"), item.type)}</span>
      </button>
      {open && (
        <SelectionActions as="pre" className="selectable mt-1 max-h-72 overflow-auto rounded-md bg-surface p-2 font-mono whitespace-pre-wrap break-words">
          {JSON.stringify(item, null, 2)}
        </SelectionActions>
      )}
    </div>
  );
}
