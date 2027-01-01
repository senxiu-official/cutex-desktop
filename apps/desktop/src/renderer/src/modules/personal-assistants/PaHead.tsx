// The 个人助理 page's title-bar head (project page v2 stage 4, owner 2026-12-03; lib/pageHeads): 「个人助理 › 岸宝 ⌄」 then
// the assistant's tabs (全部: À LA UNE · 项目 · 请求; one assistant: 今日 · 项目 · 请求 · 定期任务 · 笔记 · 设置 · 权限 · 联系人 · 历史), folding into a page menu when narrow
// (components/PageHeadRow). The picker is the project page's (assistants are a group in it); the tabs are the main
// area's shelf state (./shelfModel), so the body below is unchanged — it only drops its own picker and tab row here.
import { useI18n, type MessageKey } from "../../i18n";
import { PaFace } from "./PaMentions";
import { HEAD_CRUMB, HEAD_LEAD_CRUMB, HeadSep, PageHeadRow, type HeadTab } from "../../components/PageHeadRow";
import type { PageHeadProps } from "../../lib/pageHeads";
import { hostKey } from "../../lib/hostKeys";
import { requestGroup } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";
import { projectPicker } from "../../lib/projectPickerSlot";
import { setAlaUneScope } from "./alauneScope";
import { useMainShown } from "./mainShown";
import { isManageTab, setShelfIn, SHELF_TABS, useMainShelf, type ShelfTab } from "./shelfModel";

const ALL_TABS: readonly ShelfTab[] = ["today", "projects", "requests"];

const tabLabel = (t: (k: MessageKey) => string, id: ShelfTab) => t((isManageTab(id) ? `personal-assistants.tab.${id}` : `personal-assistants.shelf.tab.${id}`) as MessageKey);

export function PaHead(_: PageHeadProps) {
  const { t } = useI18n();
  const shown = useMainShown();
  const tab = useMainShelf((s) => s.tab);
  const one = shown?.kind === "one" ? shown : null;
  // 请求's count: what waits for the owner (this assistant's, or every assistant's under 全部).
  const decide = usePa((s) => {
    const lists = one ? [s.byHost[one.hostId]?.requests[one.assistant.id] ?? []] : Object.values(s.byHost).flatMap((h) => Object.values(h?.requests ?? {}));
    return lists.reduce((n, l) => n + l.filter((r) => requestGroup(r.state) === "decide").length, 0);
  });
  const root = (
    <button type="button" className={HEAD_LEAD_CRUMB} onClick={() => setAlaUneScope("main", { kind: "all" })} data-tip={t("personal-assistants.alaune.all")} data-pa-head-root="">
      <span className="truncate">{t("personal-assistants.nav")}</span>
    </button>
  );
  const face = one ? (
    <>
      <PaFace hostId={one.hostId} name={one.assistant.config.name} sessionId={one.assistant.sessionId} size={16} />
      <span className="min-w-0 truncate font-semibold">{one.assistant.config.name}</span>
    </>
  ) : (
    <span className="min-w-0 truncate">{t("personal-assistants.alaune.all")}</span>
  );
  const Picker = projectPicker();
  const crumbs = (
    <>
      {/* The root and its › step aside first when the head is very narrow (components/PageHeadRow): the Shelf pane's
          icon already says which page this is. */}
      <span className="flex min-w-0 shrink items-center gap-0.5" data-head-optional="">
        {root}
        <HeadSep />
      </span>
      {Picker ? <Picker
        hostId={one?.hostId ?? "local"}
        face={face}
        selected={one ? `pa:${hostKey(one.hostId, one.assistant.id)}` : undefined}
        onAssistant={(hostId, assistantId) => setAlaUneScope("main", { kind: "one", hostId, assistantId })}
      /> : <span className={HEAD_CRUMB}>{face}</span>}
    </>
  );
  // 全部 (several assistants' lists) has À LA UNE · 项目 · 请求; another tab shows as À LA UNE there (./AllShelf).
  const ids = one ? SHELF_TABS : ALL_TABS;
  const tabs: HeadTab[] = ids.map((id) => ({ id, label: tabLabel(t, id), ...(id === "requests" && decide > 0 ? { count: decide } : {}) }));
  const current = ids.includes(tab) ? tab : "today";
  return (
    <div className="flex min-w-0 flex-1" data-pa-head={one ? hostKey(one.hostId, one.assistant.id) : "all"}>
      <PageHeadRow
        crumbs={crumbs}
        tabs={tabs}
        current={current}
        onOpen={(id) => setShelfIn(useMainShelf, { tab: id as ShelfTab, ...(id === "requests" ? { project: null } : {}) })}
        navLabel={t("personal-assistants.head.tabs")}
      />
    </div>
  );
}
