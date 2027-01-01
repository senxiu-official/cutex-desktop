// 项目 › 构筑 (design §2–5): the head (phase, loadout in use, 切换 ⌄, counts), the waiting switch with its effect, then
// the views: 图 (G3, the default), 规则 (edited through a draft, G2), 预演 (G4), 流量 (G5) and 历史; 孤立清单 and 待处置 follow.
// States (design §5): a failed read never shows as 已关闭 (the head says 状态未知 and the raw code); a record from another
// host is read-only; a blocked host says so with its reason; an unconfirmed write is replayed with its action id.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Button } from "../../components/Button";
import { Banner, Segmented } from "../../components/settings/Form";
import { PageEmpty, PageToolbar } from "../../components/Page";
import { useI18n } from "../../i18n";
import { showShelfToast } from "../../lib/shelves";
import { withCode } from "../../lib/unknownCode";
import { featuresOf, useApp } from "../../store";
import type { ProjectTabProps } from "../slots";
import { WORK_MODES_FEATURE, type WorkModesList } from "../../../../shared/workModes";
import { workModesErrorText } from "./errors";
import { WorkModesHead, SwitchConfirm } from "./Head";
import { HistoryView } from "./History";
import { DraftBar } from "./DraftBar";
import { useEditing } from "./editing";
import { switchedBy, versionsOf, writable } from "./model";
import { finishIntent } from "./intents";
import { NewLoadout } from "./NewLoadout";
import { PreviewView } from "./PreviewView";
import { GraphView } from "./GraphView";
import { setPreviewForm } from "./previewing";
import { RulesView } from "./RulesView";
import { TrafficView } from "./TrafficView";
import { loadList, loadMoreModes, replayChange, useHistory, useUncertain, useWorkModes, type HistoryValue, type Read } from "./store";

type View = "graph" | "rules" | "preview" | "traffic" | "history";

export function WorkModesPage({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const on = useApp((s) => featuresOf(s, hostId).has(WORK_MODES_FEATURE));
  const read = useWorkModes(hostId, projectId, on);
  const history = useHistory(hostId, projectId, on && !!read?.value && read.value.head.binding === "current");
  const uncertain = useUncertain(hostId, projectId);
  if (!on) return null;
  const value = read?.value;
  const reload = () => void loadList(hostId, projectId);
  if (!value) {
    if (read?.status === "error") {
      return (
        <div className="flex flex-col gap-3" data-work-modes-page="unread">
          <div className="flex items-center gap-2"><span className="text-title text-muted">{t("work-modes.stateUnknown")}</span></div>
          <div role="status" className="flex flex-wrap items-center gap-2 text-ui text-warn-text">
            <span>{withCode(t, t("work-modes.readFailed"), read.code)}</span>
            <Button size="sm" variant="ghost" onClick={reload}><Icon name="refresh" size="xs" />{t("readIssue.reload")}</Button>
          </div>
        </div>
      );
    }
    return <p className="text-ui text-subtle" data-work-modes-page="loading">{t("work-modes.loading")}</p>;
  }
  return <Loaded hostId={hostId} projectId={projectId} value={value} read={read!} history={history} uncertain={!!uncertain} reload={reload} />;
}

function Loaded({ hostId, projectId, value, read, history, uncertain, reload }: {
  hostId: string; projectId: string; value: WorkModesList; read: Read<WorkModesList>; history: Read<HistoryValue> | undefined; uncertain: boolean; reload(): void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<View>("graph");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [openRule, setOpenRule] = useState<string | null>(null);
  const { head, modes } = value;
  const versions = versionsOf(head, modes.items);
  const revision = picked !== null && versions.some((v) => v.version === picked) ? picked : (versions[0]?.version ?? null);
  const editing = useEditing(hostId, projectId, head, modes.items, revision, read.status === "error");
  const items = history?.value?.items ?? [];
  const activeReceipt = switchedBy(items, head.active, history?.value?.nextBefore === null);
  const foreign = head.binding === "foreignDisabled";
  // The latest read failed: what is shown is the last read, not the state now; nothing is written from it.
  const stale = read.status === "error";
  const canWrite = writable(head) && !stale;
  const empty = head.revision === 0 && modes.items.length === 0;
  const fail = (text: string) => setError(text);
  // The next page of saved loadouts (the current pick stays); a refused page says so.
  const more = () => void loadMoreModes(hostId, projectId).then((r) => { if (r && !r.ok) fail(workModesErrorText(t, r.message, r.code)); });
  return (
    // The project page's shell gives the gutters, width and top edge (docs/ui/page-layout.md).
    <div className="flex min-w-0 flex-col gap-4" data-work-modes-page={stale ? "unread" : foreign ? "foreign" : head.phase}>
      <WorkModesHead hostId={hostId} projectId={projectId} head={head} saved={modes.items} activeReceipt={activeReceipt} onNew={() => setCreating(true)} onMore={modes.nextCursor ? more : undefined} stale={stale} />
      {read.status === "error" && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-meta text-warn-text">
          <span>{t("work-modes.error", { message: workModesErrorText(t, read.message, read.code) })}</span>
          <Button size="sm" variant="ghost" onClick={reload}>{t("readIssue.reload")}</Button>
        </div>
      )}
      {foreign && <Banner tone="info" attrs={{ "data-work-modes-banner": "foreign" }}>{t("work-modes.foreign")}</Banner>}
      {!foreign && head.binding !== "current" && <Banner attrs={{ "data-work-modes-banner": "binding" }}>{withCode(t, t("work-modes.stateUnknown"), head.binding)}</Banner>}
      {head.phase === "blocked" && (
        <Banner attrs={{ "data-work-modes-banner": "blocked" }}>
          <div>{t("work-modes.blocked")}</div>
          {head.reason && <div className="text-meta text-muted">{t("work-modes.blocked.reason", { reason: head.reason })}</div>}
        </Banner>
      )}
      {uncertain && (
        <Banner
          attrs={{ "data-work-modes-banner": "uncertain" }}
          actions={<Button size="sm" onClick={() => void replayChange(hostId, projectId).then((x) => {
            if (!x) return;
            const r = x.result;
            // Answered: finish what the write was for (close its confirmation, offer 撤销), as the first reply would have.
            if (r.ok) { const note = finishIntent(hostId, projectId, x.intent, r.value); if (note) showShelfToast(note); }
            else if (r.code !== "unreachable") fail(workModesErrorText(t, r.message, r.code));
          })}>{t("work-modes.uncertain.retry")}</Button>}
        >
          <div>{t("work-modes.uncertain")}</div>
          <div className="text-meta text-muted">{t("work-modes.uncertain.hint")}</div>
        </Banner>
      )}
      {error && (
        <div role="alert" className="flex items-start gap-2 text-ui text-warn-text" data-work-modes-error="">
          <span className="min-w-0 flex-1">{t("work-modes.failed", { message: error })}</span>
          <Button size="sm" variant="ghost" onClick={() => setError(null)} aria-label={t("work-modes.confirm.cancel")}><Icon name="close" size="xs" /></Button>
        </div>
      )}
      {canWrite && <SwitchConfirm hostId={hostId} projectId={projectId} onError={fail} />}
      {(view === "rules" || view === "graph") && !foreign && (
        <DraftBar hostId={hostId} projectId={projectId} head={head} editing={editing} onSaved={(v) => { setError(null); setPicked(v); }} onError={fail} onNotice={(text) => showShelfToast(text)} />
      )}
      {canWrite && creating && <NewLoadout hostId={hostId} projectId={projectId} head={head} onDone={() => setCreating(false)} onSaved={(text) => showShelfToast(text)} />}
      {foreign ? null : empty && !creating ? (
        <PageEmpty
          data-work-modes-empty=""
          hint={t("work-modes.empty.hint")}
          action={canWrite ? <Button variant="primary" size="sm" onClick={() => setCreating(true)}>{t("work-modes.switch.new")}</Button> : undefined}
        >
          {t("work-modes.empty")}
        </PageEmpty>
      ) : !empty ? (
        <div className="min-w-0">
          <PageToolbar align="start">
            <Segmented
              value={view}
              label={t("work-modes.view.label")}
              options={[{ value: "graph", label: t("work-modes.view.graph") }, { value: "rules", label: t("work-modes.view.rules") }, { value: "preview", label: t("work-modes.view.preview") }, { value: "traffic", label: t("work-modes.view.traffic") }, { value: "history", label: t("work-modes.view.history") }]}
              onChange={setView}
            />
            {modes.nextCursor && <Button size="sm" variant="ghost" onClick={more} data-work-modes-more="">{t("work-modes.switch.more")}</Button>}
          </PageToolbar>
          {view === "graph" ? (
            <GraphView
              hostId={hostId} projectId={projectId} head={head} saved={modes.items} editing={editing} onPick={setPicked}
              onOpenRule={(id) => { setOpenRule(id); setView("rules"); }}
              onTry={(id) => { setPreviewForm(hostId, projectId, { eventId: null, source: id }); setView("preview"); }}
            />
          ) : view === "rules" ? <RulesView hostId={hostId} projectId={projectId} head={head} saved={modes.items} editing={editing} onPick={setPicked} open={openRule} setOpen={setOpenRule} />
            : view === "preview" ? <PreviewView hostId={hostId} projectId={projectId} head={head} saved={modes.items} onOpenRule={(where, id) => {
              // A draft's rule opens on its loadout's newest saved version (the draft shows there).
              const version = "version" in where ? where.version : (modes.items.find((s) => s.id === where.draft)?.version ?? null);
              if (version !== null) setPicked(version);
              setOpenRule(id);
              setView("rules");
            }} />
            : view === "traffic" ? <TrafficView hostId={hostId} projectId={projectId} head={head} onPreview={() => setView("preview")} />
            : <HistoryView hostId={hostId} projectId={projectId} head={head} canWrite={canWrite} onError={fail} />}
        </div>
      ) : null}
    </div>
  );
}
