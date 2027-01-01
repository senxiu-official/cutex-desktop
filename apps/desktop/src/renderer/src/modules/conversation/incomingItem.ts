import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { INBOX_SIDE } from "../../lib/incomingReview";
import { lazyPage } from "../../lib/lazyPage";
import { IncomingActions } from "./IncomingActions";
import type { SideComponentItem } from "../slots";

export const incomingComponent: SideComponentItem<null, Record<string, never>> = {
  id: INBOX_SIDE,
  titleKey: "conversation.incoming.title",
  icon: ICONS.incomingReview,
  instances: "singleton",
  defaultBinding: "agent",
  placement: { home: "workspace", order: 443 },
  parseParams: () => ({}),
  init: () => null,
  useTab: function useInboxTab() {
    const { t } = useI18n();
    return { title: t("conversation.incoming.title") };
  },
  Body: lazyPage(() => import("./IncomingPanel").then(m => m.IncomingPanel)),
  // One header row: agent, pause tag, pending count, 显示已处理 and refresh beside the title.
  Actions: IncomingActions,
};
