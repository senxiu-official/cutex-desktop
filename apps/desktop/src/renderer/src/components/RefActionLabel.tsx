// A `ref.action` row's label in a menu (docs/desktop-modules.md §19.8): the item's live state for this
// ref (useState: 已加书签 / another title / why it is unavailable). Menus are built outside React, so the
// hook runs here, inside the open menu.
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import type { AppSlotEntry, CutexRef } from "../modules/slots";
import { Icon } from "@cutex-desktop/ui-icons";

export function RefActionLabel({ entry, cref, render }: { entry: AppSlotEntry<"ref.action">; cref: CutexRef; render(label: ReactNode, disabledReason?: string): ReactNode }) {
  const { t } = useI18n();
  const state = entry.item.useState?.(cref) ?? null;
  return render(
    <span title={state?.disabledReason ? undefined : state?.tooltip}>
      {t(state?.titleKey ?? entry.item.titleKey)}
      {state?.active && <Icon name="checked" size="sm" inline className="ml-1.5 text-accent" />}
    </span>,
    state?.disabledReason,
  );
}
