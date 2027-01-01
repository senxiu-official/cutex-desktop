// Images a Director forwarded with a delegation or a message (owner-attachment-forward-v1): one tile each, with where
// it came from (the owner's message; on another host, that host) and who forwarded it. The tile shows the owner's
// original when its message is loaded here, else (owner-attachment-history-read-v1) the recipient's read of it through
// main (click → full size); without either, or on 404, the image's type and size. A model that could not see it says so (此模型无法看图). Also used, with `refs` only, for
// the images a delegate / tell call of this agent forwards.
import type { ForwardedImage } from "@cutex-desktop/cutex-client/attachmentRefs";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import type { RawItem } from "../lib/timeline";
import { forwardedRefsOf } from "../lib/taskRows";
import { useConvHost } from "../lib/conversationScope";
import { attachmentFacts } from "../lib/attachmentRefs";
import { useAttachmentForward, useOwnerImage, useReceivedImage } from "../lib/useAttachmentRefs";
import { useAgentNames } from "../lib/delegationsView";
import { useApp } from "../store";
import { peerHostIn } from "../lib/crossHost";
import { lazy, Suspense } from "react";
import { EntityMention } from "./EntityIcon";

const ImageThumb = lazy(() => import("./ImageThumbs").then((m) => ({ default: m.ImageThumb })));

/** A received message's forwarded images, with origin and forwarder. */
export function ForwardedImages({ images, hostId, forwarderId, forwarderName, peerForwarder = false, recipientSessionId }: { images: readonly ForwardedImage[]; hostId: string; forwarderId: string; forwarderName?: string; peerForwarder?: boolean;
  /** The agent whose conversation shows it: with owner-attachment-history-read-v1 the image is read for it. */
  recipientSessionId?: string | null }) {
  const { t } = useI18n();
  const names = useAgentNames();
  const name = peerForwarder ? forwarderName ?? forwarderId : forwarderName && forwarderName !== forwarderId ? forwarderName : names(forwarderId);
  const remote = images.find((img) => img.origin?.hostId)?.origin ?? null;
  const on = useAttachmentForward(hostId);
  // v2: an image from another host names it (the peer directory label, else the connected host, else its id).
  const remoteLabel = useApp((s) => {
    if (!remote?.hostId) return null;
    const match = peerHostIn(s, remote.hostId);
    if (match?.hostId === hostId) return null;
    return remote.hostLabel ?? match?.label ?? remote.hostId;
  });
  if (!on || !images.length) return null;
  return (
    <div data-forwarded-images="" className="mb-2 ml-6 flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
        <Icon name="image" size="xs" aria-hidden className="text-subtle" />
        <span>{t("forwarded.count", { n: images.length })}</span>
        <span aria-hidden>·</span>
        <span>{remoteLabel ? t("forwarded.fromOwnerOnHost", { host: remoteLabel }) : t("forwarded.fromOwner")}</span>
        <span aria-hidden>·</span>
        <span>{t("forwarded.by")}</span>
        <span className="text-foreground">{peerForwarder ? name : <EntityMention entity={{ kind: "agent", id: forwarderId, name }} hostId={hostId}>{name}</EntityMention>}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {images.map((img) => <ForwardedTile key={img.ref} ref_={img.ref} mime={img.mime} size={img.size} unsupported={img.unsupported} hostId={hostId} sourceSessionId={peerForwarder ? null : img.origin?.sessionId ?? forwarderId} recipientSessionId={recipientSessionId ?? null} />)}
      </div>
    </div>
  );
}

/** How many owner images a delegate / tell call forwards (on its one line). */
export function ForwardedCount({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const on = useAttachmentForward(hostId);
  const n = forwardedRefsOf(item).length;
  if (!on || !n) return null;
  return <span className="inline-flex shrink-0 items-center gap-0.5 text-subtle" title={t("forwarded.attached", { n })} data-forwarded-count={n}><Icon name="image" size="xs" aria-hidden />{n}</span>;
}

/** The images a delegate / tell call forwards (this agent's own call): count and thumbnails. */
export function ForwardedRefs({ refs, hostId, sessionId }: { refs: readonly string[]; hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const on = useAttachmentForward(hostId);
  if (!on || !refs.length) return null;
  return (
    <div data-forwarded-refs="" className="mt-1 flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1 text-xs text-muted"><Icon name="image" size="xs" aria-hidden className="text-subtle" />{t("forwarded.attached", { n: refs.length })}</div>
      <div className="flex flex-wrap gap-1.5">
        {refs.map((ref) => <ForwardedTile key={ref} ref_={ref} mime={null} size={null} unsupported={false} hostId={hostId} sourceSessionId={sessionId} />)}
      </div>
    </div>
  );
}

function ForwardedTile({ ref_: ref, mime, size, unsupported, hostId, sourceSessionId, recipientSessionId = null }: { ref_: string; mime: string | null; size: number | null; unsupported: boolean; hostId: string; sourceSessionId: string | null; recipientSessionId?: string | null }) {
  const { t } = useI18n();
  const original = useOwnerImage(hostId, ref, sourceSessionId);
  // Not loaded here (another agent's conversation, an older page, another host): the recipient's own read (history-read-v1).
  const received = useReceivedImage(hostId, recipientSessionId, ref, !original);
  const source = original ?? received;
  const facts = attachmentFacts(mime, size);
  const tip = [ref, facts].filter(Boolean).join("\n");
  const placeholder = (
    <span className="flex h-16 w-24 flex-col items-center justify-center gap-0.5 rounded-lg border border-border bg-surface-2 px-1 text-caption text-subtle" title={tip} data-forwarded-tile="placeholder">
      <Icon name="image" size="sm" aria-hidden />
      <span className="max-w-full truncate">{facts || t("forwarded.noPreview")}</span>
    </span>
  );
  return (
    <span className="inline-flex flex-col items-start gap-0.5" data-forwarded-ref={ref}>
      {source ? (
        <Suspense fallback={placeholder}><ImageThumb image={source} hostId={hostId} title={tip} className="relative rounded-lg border border-border" imgClassName="max-h-24 max-w-36 object-cover" bounds={{ maxWidth: 144, maxHeight: 96, contentBox: true }} editAttach={false} fallback={placeholder} /></Suspense>
      ) : placeholder}
      {unsupported && (
        <span className="inline-flex items-center gap-1 rounded bg-warn/10 px-1 text-caption text-warn" data-forwarded-unsupported="">
          <Icon name="cannotSee" size="xs" aria-hidden />
          {t("forwarded.unsupported")}
        </span>
      )}
    </span>
  );
}
