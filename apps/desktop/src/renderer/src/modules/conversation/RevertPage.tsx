import { Icon } from "@cutex-desktop/ui-icons";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { IncomingActions } from "./IncomingActions";
import { IncomingPanel } from "./IncomingPanel";

export interface RevertPageProps {
  hostId: string;
  sessionId: string;
  visible: boolean;
  onBack: () => void;
}

/** The progress sub-page. Back only changes the view, even while a revert owns a pause. */
export function RevertPage({ onBack, ...target }: RevertPageProps) {
  const { t } = useI18n();
  return <div className="flex h-full min-h-0 min-w-0 flex-col" data-revert-page="">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-2">
      <Button variant="ghost" size="sm" onClick={onBack} data-revert-back="">
        <Icon name="collapsed" size="sm" className="rotate-180" />{t("conversation.agentPage.progress")}
      </Button>
      <h2 className="mr-auto text-ui font-medium">{t("conversation.incoming.title")}</h2>
      <IncomingActions {...target} />
    </div>
    <div className="min-h-0 flex-1"><IncomingPanel {...target} /></div>
  </div>;
}
