// Settings → 账号: 「Profile」 was renamed (owner 2026-12-15), said once, closable (lib/accountRenameNotice).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { dismissAccountRenameNotice, useAccountRenameNotice } from "../../lib/accountRenameNotice";

export function AccountRenameNotice() {
  const { t } = useI18n();
  if (!useAccountRenameNotice()) return null;
  return (
    <div role="note" data-account-rename-notice="" className="mb-4 flex items-start gap-2 rounded-inner border border-border bg-surface-2 px-3 py-2 text-meta text-muted">
      <p className="min-w-0 flex-1">{t("accountRename.notice")}</p>
      <button type="button" aria-label={t("accountRename.dismiss")} data-tip={t("accountRename.dismiss")} onClick={dismissAccountRenameNotice}
        className="-mr-1 shrink-0 rounded-ctl p-0.5 text-subtle hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent">
        <Icon name="close" size="sm" />
      </button>
    </div>
  );
}
