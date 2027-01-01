// The head row every card on 审批 shares (docs/ui/item-with-actions.md rule 1, UI audit P1-8): the host when the scope
// shows host marks, the type as a Tag, 「主机未连接」 with its reason when the host's data is an older copy, and on the
// right the source and time. One structure for owner approvals, paused continuations and routing reviews.
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import type { HostLook } from "../../lib/hostScope";
import { HostMark } from "../../components/HostMark";
import { InfoMark } from "../../components/InfoMark";
import { Tag } from "../../components/Tag";

/** The scope facts a card needs for its host: the mark (scope.showHostMarks) and whether its data is stale (RFC §8.5). */
export interface CardHost {
  look: HostLook | null;
  mark: boolean;
  stale: boolean;
}

export function CardHead({ host, kind, right }: { host: CardHost; kind: ReactNode; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    // Narrow cards wrap instead of overlapping (review P1-8 r1 P2-3): the host name truncates first, the type keeps
    // a minimum and ellipsizes, 「主机未连接」 and the time move to the next line when the row is full.
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-card-head="">
      {host.mark && host.look && <HostMark host={host.look} className="min-w-0 max-w-[40%] shrink" />}
      <span className="flex min-w-[3.5em] max-w-full shrink items-center" data-card-kind="">{kind}</span>
      {host.stale && (
        <span className="flex shrink-0 items-center gap-1" data-card-stale="">
          <Tag tone="attention">{t("approvals.stale")}</Tag>
          <InfoMark text={t("approvals.staleHint")} />
        </span>
      )}
      {right && <span className="ml-auto flex shrink-0 items-center gap-2">{right}</span>}
    </div>
  );
}

/** A record's time on the right of the head (relative, the exact time on hover). */
export function When({ iso }: { iso: string | null | undefined }) {
  const { locale } = useI18n();
  const now = useClock();
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return null;
  return (
    <span className="shrink-0 text-caption/[inherit] text-subtle tabular-nums" title={formatAbsolute(ms / 1000)}>
      {formatWhen(ms / 1000, now, locale)}
    </span>
  );
}
