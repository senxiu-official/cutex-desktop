// timeline.tool for `owner_pin`: one small card where the agent pinned something 「📌 放进备忘 · 要你定 · 标题 →」,
// with the pin's current state (已完成 once resolved); a click opens 备忘 at 要处理. The agent's reply text is never touched.
// Incomplete and refused calls use the same projected row as the core fallback.
import { ManagementHistoryRow } from "../../../components/ManagementHistoryRow";
import { Tag } from "../../../components/Tag";
import { useI18n } from "../../../i18n";
import { useConvHost } from "../../../lib/conversationScope";
import { managementHistory } from "../../../lib/managementHistory";
import type { RawItem } from "../../../lib/timeline";
import { services } from "../../app";
import { TimelineRowFallback } from "../../TimelineRowFallback";
import { KIND_ICON, KIND_TONE } from "./calls";
import { ALL_PINS, BOOKMARKS } from "../model";
import { usePins } from "./store";
import { Icon } from "@cutex-desktop/ui-icons";

export function PinToolRow({ item }: { item: RawItem; sessionId: string }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const history = managementHistory(item);
  const call = history?.pin;
  const live = usePins((s) => (call ? s.byHost[hostId]?.pins.find((p) => p.pinId === call.pinId) : undefined));
  if (!history) return null;
  if (history.status === "approvalRequired" || history.status === "approvalDenied") return <TimelineRowFallback />;
  if (!call) return <ManagementHistoryRow item={item} history={history} />;
  const kind = live?.kind ?? call.kind;
  const Glyph = KIND_ICON[kind];
  const title = live?.title ?? call.title;
  const state = live?.state ?? call.state;
  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => services.side.open(BOOKMARKS, ALL_PINS, { binding: { kind: "host", hostId } })}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-xs hover:bg-hover"
        data-owner-pin-call={call.pinId}
      >
        <Icon name="pin" className="shrink-0 text-accent" />
        <span className="shrink-0 text-muted">{t(`bookmarks.memo.tool.${call.action}`, { board: t("bookmarks.memo.title") })}</span>
        <Glyph size={13} className={`shrink-0 ${KIND_TONE[kind]}`} aria-label={t(`bookmarks.memo.kind.${kind}`)} />
        <span className={`min-w-0 truncate font-medium ${state === "open" ? "text-foreground" : "text-subtle line-through"}`}>{title}</span>
        {state !== "open" && <Tag>{t(`bookmarks.memo.state.${state}`)}</Tag>}
        <Icon name="go" size="xs" className="text-accent" />
      </button>
    </div>
  );
}
