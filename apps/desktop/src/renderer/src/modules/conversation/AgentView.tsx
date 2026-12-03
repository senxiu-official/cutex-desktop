// 智能体视图's body (./agentViewItem): every status panel of the agent as a section in the project overview's look
// (components/OverviewSection: the title and count outside the card, 「全部 →」 on the right). A section is capped
// in height (it scrolls inside); 「全部 →」 opens that panel alone in the Shelf — for 子智能体 (a big list) the card
// shows the start of it and its own panel is the page. The panels with nothing now share one quiet line at the end.
import { useCallback, useEffect, useState } from "react";
import type { SideBodyProps, SideTabProps, SideTabInfo, StatusItem } from "../slots";
import type { ItemId } from "../types";
import { useI18n } from "../../i18n";
import { OverviewSection } from "../../components/OverviewSection";
import { useStatusItems } from "../../lib/statusItemsView";
import { sideRegistry } from "../../lib/sideComponents";
import { STATUS_COMPONENT_PREFIX } from "../../lib/sideKinds";
import { openSide } from "../../lib/sideOpen";

/** Most sections: about six rows; 子智能体 shows a summary (its panel is the full page). */
const SECTION_MAX = 232;
const SUMMARY_MAX = 168;
const SUMMARY_ONLY = new Set(["subagents.status"]);

export function useAgentViewTab(_: SideTabProps<null>): SideTabInfo {
  const { t } = useI18n();
  return { title: t("conversation.agentView") };
}

function openFull(item: StatusItem): (() => void) | undefined {
  const kind = `${STATUS_COMPONENT_PREFIX}${item.id}` as ItemId;
  let has = false;
  try {
    has = sideRegistry().has(kind);
  } catch {
    has = false;
  }
  return has ? () => void openSide(kind, {}, { focus: true, reveal: true }) : undefined;
}

function Section({ item, sessionId, onEmpty }: { item: StatusItem; sessionId: string; onEmpty(id: string, empty: boolean): void }) {
  const { t } = useI18n();
  const status = item.useStatus(sessionId);
  const title = t(item.titleKey);
  const empty = !status;
  useEffect(() => onEmpty(item.id, empty), [onEmpty, item.id, empty]);
  useEffect(() => () => onEmpty(item.id, false), [onEmpty, item.id]);
  if (!status) return null;
  const Meta = item.Meta;
  const Body = item.Body;
  const full = openFull(item);
  return (
    <OverviewSection
      data-agent-view-section={item.id}
      title={title}
      count={Meta ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums [&>*]:inline-flex [&>*]:items-center"><Meta sessionId={sessionId} data={status.data} /></span> : undefined}
      link={full ? t("conversation.agentView.all") : undefined}
      onLink={full}
      maxHeight={SUMMARY_ONLY.has(item.id) ? SUMMARY_MAX : SECTION_MAX}
    >
      <div className="px-1.5 py-1 text-ui/[inherit]">
        <Body sessionId={sessionId} data={status.data} />
      </div>
    </OverviewSection>
  );
}

export function AgentViewBody({ sessionId }: SideBodyProps<null>) {
  const { t } = useI18n();
  const items = useStatusItems(sessionId);
  const [empty, setEmpty] = useState<ReadonlySet<string>>(new Set());
  const onEmpty = useCallback((id: string, is: boolean) => setEmpty((prev) => (prev.has(id) === is ? prev : is ? new Set([...prev, id]) : new Set([...prev].filter((x) => x !== id)))), []);
  const none = items.filter((p) => empty.has(p.item.id));
  if (!sessionId) return <div className="px-3 py-4 text-xs text-subtle">{t("conversation.agentView.noAgent")}</div>;
  return (
    <div className="h-full overflow-y-auto px-3 py-3" data-agent-view="">
      <div className="flex flex-col gap-5">
        {items.map((p) => <Section key={p.item.id} item={p.item} sessionId={sessionId} onEmpty={onEmpty} />)}
        {none.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-0.5 text-xs text-subtle" data-agent-view-empty={none.map((p) => p.item.id).join(" ")}>
            <span className="font-medium">{t("conversation.agentView.none")}</span>
            {none.map((p, i) => (
              <span key={p.item.id} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden className="text-subtle/70">·</span>}
                {p.item.icon && <p.item.icon size={12} aria-hidden className="shrink-0" />}
                {t(p.item.titleKey)}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}
