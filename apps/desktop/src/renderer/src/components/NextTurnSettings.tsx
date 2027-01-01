// A model / effort switch the runtime deferred to the next turn (lib/pendingSettings; r324 Claude runtime): beside the
// conversation's model and effort pickers, which keep showing the pair the running turn uses. Shows the pending pair
// and 「下一回合生效」; the (i) says the current turn keeps its pair. Gone when the next turn starts or the runtime
// reports the pair as effective.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { InfoMark } from "./InfoMark";

export function NextTurnSettings({ pending, current, compact = false }: { /** The pending pair as shown (model and / or effort names). */ pending: string; /** The pair the running turn uses, as shown. */ current: string; /** A narrow toolbar: the marker only (the pair is in the tip). */ compact?: boolean }) {
  const { t } = useI18n();
  const info = t("composer.settings.nextTurnInfo", { current, pending });
  return (
    <span className="flex min-w-0 shrink items-center gap-1 rounded-md bg-warn/10 px-1.5 py-0.5 text-xs text-warn-text" data-settings-next-turn="" aria-label={t("composer.settings.nextTurnLabel", { pair: pending })}>
      <Icon name="waiting" size="xs" className="shrink-0" />
      {!compact && <span className="min-w-0 max-w-32 truncate font-medium" data-settings-next-turn-pair="">{pending}</span>}
      <span className="shrink-0 whitespace-nowrap">{t("composer.settings.nextTurn")}</span>
      <InfoMark text={info} />
    </span>
  );
}
