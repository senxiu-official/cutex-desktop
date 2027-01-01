import type { AskSummary } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { delegationCanResume } from "../lib/delegations";
import { runDelegationCommand } from "../lib/delegationMenu";
import { useP2Access } from "../lib/p2Access";
import { NEXT_UP_DELEGATION_QUOTA_RETRY as retry } from "../lib/inputLedger/nextUpRegistry";
import { isShortId } from "../lib/shortIds";

/** Inline action for a provider pause on the handler's host. Same permission and command as the card. */
export function DelegationQuotaRetry({ d, host }: { d: AskSummary; host: string }) {
  const { t } = useI18n();
  const access = useP2Access(host);
  if (!access.delegations || isShortId(d.askId) || !delegationCanResume(d)) return null;
  return (
    <button type="button" className="pointer-events-auto shrink-0 rounded px-1 text-xs text-accent hover:bg-hover"
      title={t(retry.hint)} data-testid="quota-retry"
      onClick={() => void runDelegationCommand(host, d, retry.action, t)}>
      {t(retry.label)}
    </button>
  );
}
