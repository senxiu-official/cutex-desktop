// 智能体动态's 要处理 section (./agentStatus): the agent's open 备忘 in the 备忘 row look (./Board), 完成 / 不用了 on each.
import { CountBadge } from "../../../components/Tag";
import { useI18n, type MessageKey } from "../../../i18n";
import type { OwnerPinKind } from "../../../../../shared/ownerPins";
import { PinBoard } from "./Board";
import { MoreRows, useStatusListLimit } from "../../../lib/statusListLimit";
import type { PinsAgentData } from "./agentStatus";

const KIND_TITLE: Record<OwnerPinKind, MessageKey> = { decide: "bookmarks.memo.kind.decide", todo: "bookmarks.memo.kind.todo", note: "bookmarks.memo.kind.note" };

export function PinsAgentMeta({ data }: { sessionId: string; data: PinsAgentData }) {
  const { t } = useI18n();
  return (
    <>
      {data.byKind.map((k) => (
        <span key={k.kind} className="text-subtle" data-agent-pins-kind={k.kind}>
          {t(KIND_TITLE[k.kind])}
          <CountBadge count={k.n} tone={k.kind === "note" ? "neutral" : "accent"} className="ml-1" />
        </span>
      ))}
    </>
  );
}

export function PinsAgentBody({ data }: { sessionId: string; data: PinsAgentData }) {
  // On the agent page's 进展 the first few, then 「还有 N 条 · 全部 ›」 (the sub-page has them all).
  const limit = useStatusListLimit();
  return <div className="-mx-1.5 -my-1" data-agent-pins=""><PinBoard agent={data.agent} showResolved={false} headings={false} max={limit?.limit} line={limit?.compact} more={limit ? (n) => <MoreRows n={n} /> : undefined} /></div>;
}
