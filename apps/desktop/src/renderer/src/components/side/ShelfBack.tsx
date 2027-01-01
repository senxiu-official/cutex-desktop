// 返回上一页 (owner 2026-12-16): the ← at the start of a Shelf's top pane header and of the Settings Shelf's header. Shown
// only while that Shelf has a page to go back to (lib/shelfHistoryStore); its tooltip names that page and the key.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { bindingLabel } from "../../lib/keybindings";
import { withKey } from "../../lib/useKeybindings";
import { goSettingsBack, goShelfBack, useSettingsBack, useShelfBack } from "../../lib/shelfHistoryStore";

export function ShelfBackButton({ shelfId, className }: { shelfId: string; className: string }) {
  const { t } = useI18n();
  const stop = useShelfBack(shelfId);
  if (!stop) return null;
  const tip = withKey(t("shelfBack.tip", { name: stop.label || t("shelfBack.unnamed") }), bindingLabel("jumpBack"));
  return (
    <button type="button" data-side-nodrag data-shelf-back={shelfId} onClick={() => goShelfBack(shelfId)} data-tip={tip} aria-label={tip} className={className}>
      <Icon name="back" size="sm" />
    </button>
  );
}

export function SettingsBackButton({ className }: { className: string }) {
  const { t } = useI18n();
  const stop = useSettingsBack();
  if (!stop) return null;
  const tip = withKey(stop.closed ? t("shelfBack.closeSettings") : t("shelfBack.tip", { name: stop.label || t("shelfBack.unnamed") }), bindingLabel("jumpBack"));
  return (
    <button type="button" data-settings-back="" onClick={() => goSettingsBack()} data-tip={tip} aria-label={tip} className={className}>
      <Icon name="back" size="md" />
    </button>
  );
}
