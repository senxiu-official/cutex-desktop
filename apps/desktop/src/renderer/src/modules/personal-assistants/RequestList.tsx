// Assistant requests as a list (an r295 assistant's 请求 tab, the page's 全部请求, an r295 project's 助理请求 tab):
// 待确认 · 进行中 · 已结束; a row shows the state, what it asks for, the project with its host, the Director and when it
// last changed; opening a row shows its confirmation card in place. Rows carry their host (owner 2026-11-25: requests
// show which host they belong to). r296 hosts page their requests newest first instead (PagedRequests), with the
// same rows.
import { useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { Segmented } from "../../components/settings/Form";
import type { PaAssistant, PaRequest } from "../../../../shared/personalAssistants";
import { requestGroup, type RequestGroup } from "../../lib/personalAssistants";
import { formatAbsolute } from "../../lib/time";
import { RequestCard, RequestMarker } from "./RequestCard";
import { requestResultWords, requestStatusWord, RequestStatusTag, ResultBits } from "./RequestResults";
import { projectName, rowKey, sessionName, usePaRequestCapsOf, type PaHost, type PaRequestCaps } from "./paHooks";
import { useLongList } from "../../lib/longList";
import { FilterNone, LongListBar } from "../../components/LongListBar";

/** What the request lists' filter matches on a row (长列表 C): the words the row shows. */
/** The words a request row shows (its status tag and result line as the host's capabilities make them; review baad8760d). */
export function requestRowText(t: ReturnType<typeof useI18n>["t"], request: PaRequest, assistant: PaAssistant, host: PaHost | undefined, caps: PaRequestCaps): (string | null | undefined)[] {
  return [
    request.outcome, requestStatusWord(t, request, caps), ...requestResultWords(t, request, caps).map((b) => b.text),
    projectName(host, request.projectId), host?.label, request.director.sessionId ? sessionName(host, request.director.sessionId) : null, assistant.config.name,
  ];
}
import { requestHostOf } from "./requestHost";
import { AgentName, PaAgentMention, ProjectName } from "./PaMentions";
import { tNodes } from "../../lib/textNodes";

import { Fragment, type ReactNode } from "react";

export interface RequestRowData {
  hostId: string;
  assistant: PaAssistant;
  request: PaRequest;
}

const GROUPS: readonly RequestGroup[] = ["decide", "open", "done"];

const atText = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatAbsolute(Math.floor(ms / 1000)) : iso;
};

/** One request row; opened, its confirmation card under it. */
export function RequestRow({ hostId, assistant, request, host, expanded, onToggle, showHost, showAssistant, readOnly }: { hostId: string; assistant: PaAssistant; request: PaRequest; host: PaHost | undefined; expanded: boolean; onToggle(): void; showHost: boolean; showAssistant: boolean; readOnly: boolean }) {
  const { t } = useI18n();
  const director: ReactNode = request.director.sessionId ? <AgentName host={host} sessionId={request.director.sessionId} /> : t("personal-assistants.card.vacant");
  const via = showAssistant ? tNodes(t, "personal-assistants.projectTab.via", { name: assistant.sessionId ? <PaAgentMention hostId={hostId} sessionId={assistant.sessionId} name={assistant.config.name} /> : assistant.config.name }) : null;
  const marks = [
    request.occurrence ? t("personal-assistants.requests.occurrence", { at: atText(request.occurrence.scheduledAt) }) : null,
    request.dueAt && !request.occurrence ? t("personal-assistants.requests.due", { at: atText(request.dueAt) }) : null,
  ];
  const meta = ([<ProjectName key="p" host={host} hostId={request.projectRef ? undefined : hostId} projectId={request.projectId} />, showHost && host ? host.label : null, director, via, ...marks] as ReactNode[]).filter(Boolean).map((part, i) => <Fragment key={i}>{i > 0 && " · "}{part}</Fragment>);
  return (
    <li className="border-b border-border/60 last:border-b-0" data-pa-request-row={request.id}>
      <button type="button" className="press flex w-full min-w-0 items-start gap-2 rounded-md px-1 py-1.5 text-left hover:bg-surface-2/60" aria-expanded={expanded} onClick={onToggle}>
        <span className="mt-0.5 shrink-0 text-subtle">{expanded ? <Icon name="expand" /> : <Icon name="collapsed" />}</span>
        <span className="mt-px flex shrink-0 items-center gap-1"><RequestStatusTag hostId={hostId} request={request} /><RequestMarker hostId={hostId} request={request} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui/[inherit]">
            {request.occurrence && <Icon name="recurring" size="xs" className="mr-1 inline text-subtle" data-pa-occurrence="" />}
            {request.outcome}
          </span>
          <ResultBits hostId={hostId} request={request} line />
          <span className="block truncate text-caption/[inherit] text-subtle">{meta}</span>
        </span>
      </button>
      {expanded && <RequestCard hostId={hostId} assistant={assistant} request={request} host={host} readOnly={readOnly} />}
    </li>
  );
}

export function RequestList({ rows, hosts, showAssistant, showHost, readOnlyHosts, initialOpen = null, loadedOnly = false }: { rows: readonly RequestRowData[]; hosts: readonly PaHost[]; showAssistant: boolean; showHost: boolean; readOnlyHosts: ReadonlySet<string>; /** A request to show opened (from 今日). */ initialOpen?: string | null; /** Older requests than the rows exist: the filter says it looks at what is loaded. */ loadedOnly?: boolean }) {
  const { t } = useI18n();
  const counts = useMemo(() => {
    const c: Record<RequestGroup, number> = { decide: 0, open: 0, done: 0 };
    for (const r of rows) c[requestGroup(r.request.state)] += 1;
    return c;
  }, [rows]);
  const preset = initialOpen ? rows.find((r) => r.request.id === initialOpen) : undefined;
  const [group, setGroup] = useState<RequestGroup>(() => (preset ? requestGroup(preset.request.state) : counts.decide ? "decide" : counts.open ? "open" : "decide"));
  const [open, setOpen] = useState<string | null>(preset ? rowKey(preset.hostId, preset.request.id) : null);
  const inGroup = rows
    .filter((r) => requestGroup(r.request.state) === group)
    .sort((a, b) => (group === "done" ? b.request.updatedAt.localeCompare(a.request.updatedAt) : a.request.updatedAt.localeCompare(b.request.updatedAt)));
  const capsOf = usePaRequestCapsOf();
  const search = useLongList(inGroup, { page: Infinity, text: (r) => requestRowText(t, r.request, r.assistant, requestHostOf(r.request, hosts.find((h) => h.hostId === r.hostId), hosts), capsOf(r.hostId, r.request.assistantId)) });
  const shown = search.matched;
  return (
    <div data-pa-requests="">
      <div className="mb-2">
        <Segmented
          value={group}
          label={t("personal-assistants.tab.requests")}
          onChange={setGroup}
          options={GROUPS.map((g) => ({ value: g, label: `${t(`personal-assistants.requests.${g}` as MessageKey)} ${counts[g]}` }))}
        />
      </div>
      <LongListBar list={search} loadedOnly={loadedOnly} />
      {inGroup.length > 0 && shown.length === 0 ? <FilterNone loadedOnly={loadedOnly} /> : shown.length === 0 ? (
        <div className="py-3 text-ui/[inherit] text-subtle" data-pa-requests-none={group}>{t(`personal-assistants.requests.none.${group}` as MessageKey)}</div>
      ) : (
        <ul className="flex flex-col">
          {shown.map(({ hostId, assistant, request }) => {
            const key = rowKey(hostId, request.id);
            return (
              <RequestRow
                key={key}
                hostId={hostId}
                assistant={assistant}
                request={request}
                host={requestHostOf(request, hosts.find((h) => h.hostId === hostId), hosts)}
                expanded={open === key}
                onToggle={() => setOpen(open === key ? null : key)}
                showHost={showHost}
                showAssistant={showAssistant}
                readOnly={readOnlyHosts.has(hostId)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
