import type { ArtifactLinkToken } from "@cutex-desktop/cutex-client/mentions";
import { Icon } from "@cutex-desktop/ui-icons";

/**
 * A pinned artifact cited in the draft (`[name vN](cutex:artifact/af-…@N)`, mention-grants-v1 composers): its name and
 * the exact version, which is what a share lets the recipient read. The text written and sent stays the link itself.
 */
export function ArtifactMentionChip({ token }: { token: ArtifactLinkToken }) {
  const label = token.label || `${token.artifactId.slice(0, 11)}… v${token.version}`;
  return <span data-mention-chip="boxed" data-artifact-mention-chip={token.artifactId} data-artifact-version={token.version} role="img" aria-label={label} title={`${label} · ${token.artifactId}@${token.version}`}
    className="inline-flex max-w-full items-baseline gap-1 rounded border border-accent/25 bg-accent/10 px-1 text-foreground">
    <Icon name="artifact" size="xs" className="shrink-0 self-center" />
    <span className="min-w-0 truncate">{label}</span>
  </span>;
}
