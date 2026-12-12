// The 服务 page's title (owner 2026-12-07): the entry is 「服务」; its management view (`view=manage`, one Shelf tab with the
// entry) is 「服务 › 管理」 with 服务 a link back to the entry.
import { useI18n } from "../../i18n";
import type { PageCrumb } from "../slots";
import type { PageParams } from "../types";

export function useServicesTitle(params: PageParams): readonly PageCrumb[] {
  const { t } = useI18n();
  return params?.view === "manage"
    ? [{ text: t("services.nav"), to: { page: "services.page", params: {} } }, { text: t("services.manage.crumb") }]
    : [{ text: t("services.nav") }];
}
