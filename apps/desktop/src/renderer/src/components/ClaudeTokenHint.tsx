// The Claude access-token hint as a quiet line (lib/claudeTokenHint): the explanation, cutex's code / words on hover.
import { useI18n } from "../i18n";
import { claudeTokenHintKey, type ClaudeTokenHint } from "../lib/claudeTokenHint";
import { Icon } from "@cutex-desktop/ui-icons";

export function ClaudeTokenHintLine({ hint, loggedIn = null, className = "" }: { hint: ClaudeTokenHint; loggedIn?: boolean | null; className?: string }) {
  const { t } = useI18n();
  const text = t(claudeTokenHintKey(loggedIn));
  const title = hint.raw ? `${text}\n${t("claudeQuota.tokenRaw", { raw: hint.raw })}` : text;
  return (
    <p data-claude-token-hint={hint.problem} className={`flex min-w-0 items-start gap-1 text-xs text-subtle ${className}`} title={title}>
      <Icon name="info" size="xs" inline className="mt-px shrink-0" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}
