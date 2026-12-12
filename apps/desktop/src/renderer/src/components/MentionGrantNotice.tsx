// Above the input box, mention grants v1 only: why a send did not go (a chip that could not be shared — the draft is
// kept whole, with 重试 and 仅发送引用 beside the reason; no dialog at Send), a send being prepared, and the links of a
// pasted block (they stay text; each can be shared from here).
import { TriangleAlert, Link2, LoaderCircle } from "lucide-react";
import { useI18n } from "../i18n";
import { useMentionGrants, setOffers } from "../lib/mentionGrantStore";
import { failureCodeLine, failureText } from "../lib/mentionGrantMenu";
import { grantFallbackReason } from "../lib/mentionGrantReasons";
import { useArtifactWhere, useChipPeerHost } from "../lib/artifactOrigins";
import { InfoMark } from "./InfoMark";
import type { PastedLink } from "@cutex-desktop/cutex-client/mentions";

const NAME_MARK = "\u0001";
/** The title with the shared thing's name at 600 (owner 2026-12-03: entity names in a one-line event). */
function NamedTitle({ text, name }: { text: string; name: string }) {
  const at = text.indexOf(NAME_MARK);
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<span className="font-semibold" data-grant-failure-name="">{name}</span>{text.slice(at + NAME_MARK.length)}</>;
}

export function MentionGrantNotice({ draft, recipientHost, offers, onRetry, onReferenceOnly, onShare }: {
  draft: string; recipientHost: string; offers: readonly PastedLink[];
  onRetry(): void; onReferenceOnly(): void; onShare(link: PastedLink): void;
}) {
  const { t } = useI18n();
  const sending = useMentionGrants(s => s.sending[draft]);
  const labels = useMentionGrants(s => s.labels);
  const failedChip = useMentionGrants(s => (s.sending[draft]?.phase === "failed" && s.sending[draft]?.key ? s.drafts[draft]?.[s.sending[draft]!.key!] : undefined));
  const where = useArtifactWhere(failedChip, recipientHost);
  const peerHost = useChipPeerHost(failedChip, recipientHost, sending?.phase === "failed" ? sending.error.peerHostId : null);
  if (!sending && !offers.length) return null;
  return <div className="flex flex-col gap-1 pb-1.5 text-caption" data-mention-grant-notice="">
    {sending?.phase === "failed" && (
      <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-warn" data-grant-failure={sending.error.code} data-grant-reason={grantFallbackReason(sending.error.code) ?? "other"}>
        <TriangleAlert size={13} className="shrink-0" aria-hidden />
        <span className="min-w-0">
          {sending.key ? <NamedTitle text={t("mention-grants.failure.title", { name: NAME_MARK })} name={labels[sending.key] ?? ""} /> : t("mention-grants.notSent")}
          {" · "}{failureText(t, sending.error.code, where, sending.error.reasonCode, peerHost, sending.error.cause)}
          {/* The host's own code (and HTTP status) behind the words, for finding the cause (owner: unknown codes stay visible). */}
          <InfoMark className="ml-1 align-middle" text={t("mention-grants.failure.codeTip", { code: failureCodeLine(sending.error) })} />
        </span>
        <span className="flex gap-1.5">
          <button type="button" data-grant-retry="" onClick={onRetry} className="rounded px-1.5 py-0.5 text-foreground hover:bg-surface-2">{t("mention-grants.retry")}</button>
          <button type="button" data-grant-reference-only="" onClick={onReferenceOnly} className="rounded px-1.5 py-0.5 text-foreground hover:bg-surface-2">{t("mention-grants.referenceOnly")}</button>
        </span>
      </div>
    )}
    {(sending?.phase === "preparing" || sending?.phase === "checking") && (
      <div role="status" className="flex items-center gap-1.5 text-muted">
        <LoaderCircle size={12} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
        <span>{sending.phase === "checking" ? t("mention-grants.checkingSent") : t("mention-grants.failure.checking")}</span>
      </div>
    )}
    {offers.length > 0 && (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted" data-grant-offers="">
        <Link2 size={13} className="shrink-0" aria-hidden />
        <span>{t("mention-grants.paste.offer")}</span>
        {offers.map(link => <button key={`${link.start}:${link.raw}`} type="button" data-grant-offer={link.kind} onClick={() => onShare(link)} className="max-w-48 truncate rounded bg-surface-2 px-1.5 py-0.5 text-foreground hover:bg-surface-2/70">
          {t("mention-grants.paste.share", { name: link.name ?? (link.kind === "agent" ? link.id.slice(-8) : `${link.artifactId.slice(0, 11)}…`) })}
        </button>)}
        <button type="button" onClick={() => setOffers(draft, [])} className="rounded px-1.5 py-0.5 hover:bg-surface-2">{t("mention-grants.paste.dismiss")}</button>
      </div>
    )}
  </div>;
}
