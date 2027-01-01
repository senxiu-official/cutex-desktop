// 协作 › 跨主机, one line under a host (owner 2026-12-26: 「这个UI也得改，我翻了几十层」): what that host may do here at a
// glance — the review mode in force (with 同一主人默认 when it is cutex's default), whether its notes may wake, and the
// trust ceiling (假定对方权限). Each part opens the record's details at that row (lib/peerLinksNav).
import { effectiveReviewOf, type PeerReview, type PeerView } from "../../../../shared/peers";
import { useI18n, type MessageKey } from "../../i18n";
import type { PeerFocusRow } from "../../lib/peerLinksNav";

const REVIEW: Record<PeerReview, MessageKey> = {
  always: "peers.policy.review.always",
  ifTargetWider: "peers.policy.review.ifTargetWider",
  never: "peers.policy.review.never",
};
const SOURCE_SHORT: Record<string, MessageKey> = {
  sameOwnerDefault: "peers.summary.source.sameOwnerDefault",
  pairingDefault: "peers.summary.source.pairingDefault",
};
const SANDBOX: Record<string, MessageKey> = {
  "read-only": "peers.policy.sandbox.readOnly",
  "workspace-write": "peers.policy.sandbox.workspaceWrite",
  "danger-full-access": "peers.policy.sandbox.full",
};

const PART = "rounded text-left hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none";

export function PolicySummary({ peer, onOpen }: { peer: PeerView; onOpen(row: PeerFocusRow): void }) {
  const { t } = useI18n();
  // A record read without its policy (an older or partial answer) has nothing to sum up.
  if (!peer.policy?.inbound) return null;
  const review = effectiveReviewOf(peer);
  const source = review.source && SOURCE_SHORT[review.source] ? t(SOURCE_SHORT[review.source]!) : null;
  const reviewText = source ? t("peers.summary.reviewWithSource", { mode: t(REVIEW[review.review]), source }) : t(REVIEW[review.review]);
  const i = peer.policy.inbound;
  // An older host has no wake setting: nothing is said about it.
  const wake = typeof i.tellWake === "boolean" ? i.tellWake : null;
  const caps = i.assumedCaps ?? { sandbox: null, networkAccess: false, unrestrictedServices: false };
  const sandbox = caps.sandbox ? (SANDBOX[caps.sandbox] ? t(SANDBOX[caps.sandbox]!) : caps.sandbox) : "—";
  const extras = [caps.networkAccess ? t("peers.summary.network") : null, caps.unrestrictedServices ? t("peers.summary.services") : null].filter(Boolean);
  const hint = t("peers.summary.openHint");
  const parts: { row: PeerFocusRow; text: string; data?: Record<string, string> }[] = [
    { row: "review", text: t("peers.summary.review", { mode: reviewText }), data: { "data-review": review.review, "data-review-source": review.source ?? "" } },
    ...(wake !== null ? [{ row: "wake" as const, text: t(wake ? "peers.summary.wakeOn" : "peers.summary.wakeOff") }] : []),
    { row: "caps", text: t("peers.summary.caps", { caps: [sandbox, ...extras].join(t("peers.summary.sep")) }) },
  ];
  // The 「·」 trails the part before it (kept on that line), so a wrapped line starts with a part, never with a dot.
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted" data-peer-summary={peer.id}>
      {parts.map((p, n) => (
        <span key={p.row} className="inline-flex min-w-0 items-center gap-x-2">
          <button type="button" className={PART} data-tip={hint} onClick={() => onOpen(p.row)} data-peer-summary-part={p.row} {...p.data}>
            {p.text}
          </button>
          {n < parts.length - 1 && <span aria-hidden="true" data-peer-summary-sep="">·</span>}
        </span>
      ))}
    </span>
  );
}
