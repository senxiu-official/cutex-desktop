// 项目 › 委托 › 成员请示 (a part of the 委托 page, lib/projectPages LANDS): the project's requests — who asked, the kind,
// the state, the words, a linked delegation, and how the Director replied (earlier replies folded). 待处理 (open: waiting
// for a reply, for details, or being coordinated) or 全部 (with recent closed ones). Read-only for the owner: members ask
// and the Director replies with their own tool. A state or kind this version does not know shows its raw code.
import { useState } from "react";
import type { MemberRequest, MemberRequestResponse } from "@cutex-desktop/cutex-client/memberRequests";
import { useI18n, type MessageKey } from "../../i18n";
import { Avatar } from "../../components/Avatar";
import { Tag, type TagTone } from "../../components/Tag";
import { openDelegationDetail } from "../../lib/delegationOpen";
import { delegationDisplayId } from "../../lib/shortIds";
import { formatWhen, useClock } from "../../lib/time";
import { useHostData } from "../../lib/useHostScope";
import { memberRequestsErrorText } from "./errors";
import { sidebarOf, useApp } from "../../store";
import type { ProjectTabProps } from "../slots";
import { loadMore, useMemberRequests, type Filter } from "./store";
import { byNewest } from "../../lib/longList";
import { usePagedList } from "../../lib/listPages";
import { MEMBER_REQUEST_PAGE_MAX, useHostPager } from "../../lib/hostListPages";
import { HostListPager } from "../../components/ListPager";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";

const KIND: Record<string, MessageKey> = {
  decision: "member-requests.kind.decision",
  staffing: "member-requests.kind.staffing",
  assistance: "member-requests.kind.assistance",
};
const STATE: Record<string, MessageKey> = {
  pending: "member-requests.state.pending",
  needsDetails: "member-requests.state.needsDetails",
  coordinating: "member-requests.state.coordinating",
  answered: "member-requests.state.answered",
  declined: "member-requests.state.declined",
  withdrawn: "member-requests.state.withdrawn",
};
const TONE: Record<string, TagTone> = { pending: "attention", needsDetails: "attention", coordinating: "accent", answered: "ok", declined: "danger", withdrawn: "neutral" };

type T = ReturnType<typeof useI18n>["t"];
/** A known code in words; an unknown one as itself (owner rule: show the raw code). */
const codeWords = (t: T, map: Record<string, MessageKey>, code: string) => (map[code] ? t(map[code]!) : code);
const seconds = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms / 1000 : null;
};

function useNames(hostId: string) {
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const all = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])];
  return (id: string) => all.find((s) => s.cutexSessionId === id);
}

function When({ iso }: { iso: string }) {
  const { locale } = useI18n();
  const now = useClock();
  const s = seconds(iso);
  return <time dateTime={iso} title={iso} className="shrink-0 text-caption text-subtle">{s === null ? iso : formatWhen(s, now, locale)}</time>;
}

function Reply({ r, name }: { r: MemberRequestResponse; name: string }) {
  const { t } = useI18n();
  return (
    <div className="mt-2 rounded-lg border-l-2 border-accent/50 bg-surface-2/50 px-3 py-2" data-member-request-reply="">
      <div className="flex items-center gap-2 text-caption text-muted">
        <span className="min-w-0 truncate">{t("member-requests.reply", { name, epoch: r.directorEpoch })}</span>
        <span className="ml-auto" />
        <When iso={r.at} />
      </div>
      <p className="selectable mt-1 text-sm whitespace-pre-wrap break-words">{r.text}</p>
    </div>
  );
}

function RequestCard({ hostId, item }: { hostId: string; item: MemberRequest }) {
  const { t } = useI18n();
  const party = useNames(hostId);
  const nameOf = (id: string) => party(id)?.displayName ?? id;
  const requester = party(item.requesterSessionId);
  const [earlier, setEarlier] = useState(false);
  return (
    <li className="rounded-xl border border-border px-4 py-3" data-member-request={item.requestId} data-member-request-state={item.state}>
      <div className="flex min-w-0 items-center gap-2">
        <Avatar name={nameOf(item.requesterSessionId)} avatar={requester?.avatar} seed={item.requesterSessionId} size={16} />
        <span className="min-w-0 truncate text-sm font-medium">{t("member-requests.from", { name: nameOf(item.requesterSessionId) })}</span>
        <Tag data-member-request-kind={item.kind}>{codeWords(t, KIND, item.kind)}</Tag>
        <Tag tone={TONE[item.state] ?? "neutral"} data-member-request-state-tag={item.state}>{codeWords(t, STATE, item.state)}</Tag>
        <span className="ml-auto" />
        <When iso={item.createdAt} />
      </div>
      <p className="selectable mt-2 text-sm whitespace-pre-wrap break-words">{item.text}</p>
      {/* What the member added later, in the order sent (the host keeps no time for each). */}
      {item.supplements.map((text, i) => (
        <div key={i} className="mt-2 border-l-2 border-border pl-3" data-member-request-supplement={i + 1}>
          <div className="text-caption text-subtle">{t("member-requests.supplement", { name: nameOf(item.requesterSessionId), n: i + 1 })}</div>
          <p className="selectable mt-0.5 text-sm whitespace-pre-wrap break-words">{text}</p>
        </div>
      ))}
      {item.delegationId && (
        <button type="button" onClick={() => openDelegationDetail(hostId, item.delegationId!)} className="press mt-1.5 text-caption text-subtle underline-offset-2 hover:text-foreground hover:underline" data-member-request-delegation={item.delegationId}>
          {t("member-requests.delegation")} · {delegationDisplayId(item.delegationId)}
        </button>
      )}
      {item.replies.length > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={earlier} onClick={() => setEarlier(!earlier)} className="press text-caption text-subtle hover:text-foreground" data-member-request-earlier="">
            {t("member-requests.earlier", { n: item.replies.length })}
          </button>
          {earlier && item.replies.map((r) => <Reply key={`${r.revision}-${r.at}`} r={r} name={nameOf(r.directorSessionId)} />)}
        </div>
      )}
      {item.response && <Reply r={item.response} name={nameOf(item.response.directorSessionId)} />}
    </li>
  );
}

const chip = (on: boolean) => `press shrink-0 rounded-md px-2 py-1 text-xs ${on ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:bg-surface-2/60"}`;

/** The 成员请示 part of 项目 › 委托. */
export function MemberRequestsPage({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>("pending");
  // Read again when the connection comes back (what changed meanwhile, the Director included).
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const read = useMemberRequests(hostId, projectId, filter, connected);
  const party = useNames(hostId);
  const value = read?.value;
  // 长列表 (docs/ui/long-list.md §3, batch 1): requests are events — newest first; the list is the part, its filter bar
  // on top and the host's pages kept and paged at the bottom; the filter covers what is read, on who asked, the words,
  // the kind and state as shown, and the delegation.
  const nameOf = (id: string) => party(id)?.displayName ?? id;
  const [loading, setLoading] = useState(false);
  const more = () => { setLoading(true); return loadMore(hostId, projectId, filter).finally(() => setLoading(false)); };
  const list = usePagedList(value?.items ?? [], {
    id: "member-requests.list", scope: filter,
    compare: byNewest((item) => item.createdAt),
    text: (item) => [nameOf(item.requesterSessionId), item.text, ...item.supplements, codeWords(t, KIND, item.kind), codeWords(t, STATE, item.state), item.delegationId, item.response?.text],
  });
  // The host gives 50 requests a page: 20 or 50 a page here (review 4157ce3b3 P2-6).
  const pager = useHostPager(list, { more: !!value?.nextCursor, loading, loadMore: more, max: MEMBER_REQUEST_PAGE_MAX, source: `${hostId}/${projectId}` });

  return (
    <div data-member-requests="" data-member-requests-filter={filter}>
      <div className="mb-2 flex flex-wrap items-center gap-1" role="tablist">
        {(["pending", "all"] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={chip(filter === f)} data-member-requests-chip={f}>
            {t(f === "pending" ? "member-requests.filter.pending" : "member-requests.filter.all")}
          </button>
        ))}
        {value && (
          <span className="ml-auto text-caption text-subtle" data-member-requests-director={value.director?.sessionId ?? ""}>
            {value.director ? t("member-requests.director", { name: party(value.director.sessionId)?.displayName ?? value.director.sessionId, epoch: value.director.epoch }) : t("member-requests.noDirector")}
          </span>
        )}
      </div>
      {value && !value.settings.enabled && <p className="mb-2 text-xs text-subtle" data-member-requests-trial-off="">{t("member-requests.trialOff")}</p>}
      {read?.status === "error" && <p className="mb-2 text-xs text-danger" data-member-requests-error={read.code}>{t("member-requests.error", { message: memberRequestsErrorText(t, read.message, read.code) })}</p>}
      {!value && read?.status !== "error" && <p className="text-sm text-subtle">{t("member-requests.loading")}</p>}
      {value && value.items.length === 0 && <p className="text-sm text-subtle" data-member-requests-empty="">{t(filter === "pending" ? "member-requests.empty.pending" : "member-requests.empty.all")}</p>}
      {value && value.items.length > 0 && (() => {
        const loadedOnly = !!value.nextCursor;
        const filtered = !!list.query.trim();
        const loadedNote = filtered && loadedOnly && <p className="py-1.5 text-xs text-subtle" data-list-loaded-only="">{t("list.loadedOnly")}</p>;
        return (
          <ListSubPage query={list.query} onQuery={list.setQuery} order={t("list.order.newest")} view={list.view} placeholder={loadedOnly ? t("list.loadedOnly") : undefined}
            empty={list.matched.length ? undefined : <>{loadedNote}<ListSubPageEmpty filtered={filtered} loadedOnly={loadedOnly}>{t(filter === "pending" ? "member-requests.empty.pending" : "member-requests.empty.all")}</ListSubPageEmpty></>}
            pager={<HostListPager {...pager} />}>
            {loadedNote}
            <ul className="flex flex-col gap-2 py-3">
              {list.rows.map((item) => <RequestCard key={item.requestId} hostId={hostId} item={item} />)}
            </ul>
          </ListSubPage>
        );
      })()}
    </div>
  );
}
