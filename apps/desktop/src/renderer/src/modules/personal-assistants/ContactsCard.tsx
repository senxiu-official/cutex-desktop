// 联络 (owner 2026-12-02; contract v1 .claude/reports/pa-communications-contract-20261202.md): one assistant's messaging
// with other assistants and Directors, a management tab of the 个人助理 Shelf (设置's 联络 row opens it: one place).
// - {{assistant}}之间: every other assistant, a switch per direction (可以发给它 is set on this assistant's home; 它可以发来
//   on the peer's home, read from there). Same-owner pairs are on both ways by default; another host is named; a peer
//   whose host lacks the capability says 需要主机升级, one whose host is not connected 暂不可查. A peer on another host
//   whose two hosts were never enrolled as the same owner's (its sides 已暂停 / not listed) gets 「这两台都是我的」 in
//   place (components/OwnerPairAction, owner 2026-12-16); a same-owner pair whose link is down says so.
// - 可以回复它的{{director}}: each Director that may reply, where the right came from, when it ends, last use; 撤销, and
//   恢复 for one revoked (only the owner restores it).
//   A remote Director's active row also has 允许发送请求 (R2 .claude/reports/R2-contract-rush.md; ./directorRequest):
//   no wake right; off restores the automatic note / reply timeout; with no remote Director yet the section says to have
//   the assistant reach one first. 开启 answered unchanged=true is not shown as usable (a re-pairing or new Director
//   leaves the old row saying request while sends are refused): the owner is told to have the assistant reach it again.
// - 自动回复权限的有效期 (default 7 days).
// - 消息唤醒 (owner 2026-12-16, r337 pa-message-wake-v1; ./wakeModel): 被消息叫醒 and, per local project, @-granted member
//   and Director, 立即叫醒 / 合并 N 分钟 / 不叫醒 with where it comes from; an older host hides it and says why.
// - 最近互发: summary and receipt only (proposed route; a host without it says so).
// A home host without the capability: 需要主机升级. Explanations sit behind ⓘ. Writes are never shown before the host
// confirms them.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { PaCommChange, PaCommGrant, PaCommPage, PaCommPatch, PaCommRecent } from "../../../../shared/paContacts";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { Button, ErrorNote, IconButton, InfoTip, Notice, Section, Select, SettingRow, SettingsGroup, Toggle } from "../../components/settings/Form";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { openPeerLinks } from "../../lib/peerLinksNav";
import { PEERS_FEATURE } from "../../../../shared/peers";
import { ArmedRemove } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { OwnerPairAction } from "../../components/OwnerPairAction";
import { useI18n, type MessageKey } from "../../i18n";
import { paDefaultSummary } from "@cutex-desktop/cutex-client/systemEvents";
import { usePa } from "../../lib/personalAssistantStore";
import { formatAbsolute, formatAt, formatWhen, useNow } from "../../lib/time";
import { codeOf, COMM_ERROR_CODES, directorRows, hasCommunications, pageKey, peerRows, refName, ttlChoices, ttlKey, ttlOf, type DirectorRow, type PeerRow, type PeerSide, type SuspendReason } from "./contactsModel";
import { newActionId, patchCommunications, patchCommunicationsExact, readCommunications, readRecent } from "./contactsIo";
import { directorRequestWrite, requestGuide, requestOn, requestSwitchable, sendDirectorRequest } from "./directorRequest";
import { canInherit, DEFAULT_WAKE, hasWake, localProjectOf, memberWakeRows, PA_MESSAGE_WAKE_FEATURE, projectWakeRows, rowWake, wakeChoices, wakeKey, wakeOf, wakeText, type RowWake, type WakeSource } from "./wakeModel";
import { offerUndo } from "../../lib/undoToast";
import type { PaWake } from "../../../../shared/paContacts";
import { takePaWakeReveal, usePaWakeReveal } from "../../lib/paWakeNav";
import { useOwnerDocument } from "../../lib/ownerContext";
import { paErrorText, type PaHost } from "./paHooks";
import { allAssistants } from "./todayModel";

type T = ReturnType<typeof useI18n>["t"];
const POLL_MS = 30_000;
const secs = (iso: string) => Date.parse(iso) / 1000;

function errorText(e: unknown, t: T): string {
  const code = codeOf(e);
  return code && (COMM_ERROR_CODES as readonly string[]).includes(code) ? t(`personal-assistants.contacts.error.${code}` as MessageKey) : paErrorText(e, t);
}

/** What the 允许发送请求 row says after a write (none: nothing beyond the switch). */
type RequestNote = { grantId: string } & ({ kind: "unchanged" } | { kind: "unconfirmed"; patch: PaCommPatch; code: string | null } | { kind: "reread"; code: "revision_conflict" | "action_conflict" } | { kind: "upgrade" });

function ttlLabel(t: T, days: number | null): string {
  return days === null ? t("personal-assistants.contacts.ttl.untilRevoked") : t("personal-assistants.contacts.ttl.days", { n: days });
}

export function ContactsCard({ hostId, host, hosts, assistant, readOnly }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; readOnly: boolean }) {
  const { t } = useI18n();
  const supported = hasCommunications(host);
  const byHost = usePa((s) => s.byHost);
  const everyone = useMemo(() => allAssistants(byHost), [byHost]);
  const [pages, setPages] = useState<ReadonlyMap<string, PaCommPage | null>>(new Map());
  const [recent, setRecent] = useState<PaCommRecent[] | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestNote, setRequestNote] = useState<RequestNote | null>(null);
  // The page's latest revision for a write made later (撤销 after 改回继承 runs after the page was read again).
  const latestSelf = useRef<{ hostId: string; assistantId: string; revision: number } | null>(null);
  const online = !!host?.online;
  // Whose pages to read: this assistant's, and each peer's whose host is connected with the capability (它可以发来).
  const sources = useMemo(() => {
    const list = [{ hostId, assistantId: assistant.id }];
    for (const o of everyone) {
      if (o.hostId === hostId && o.assistant.id === assistant.id) continue;
      const h = hosts.find((x) => x.hostId === o.hostId);
      if (h?.online && hasCommunications(h)) list.push({ hostId: o.hostId, assistantId: o.assistant.id });
    }
    return list;
  }, [everyone, hosts, hostId, assistant.id]);
  const sourcesKey = sources.map((s) => pageKey(s.hostId, s.assistantId)).join("|");
  const load = useCallback(async () => {
    const next = new Map<string, PaCommPage | null>();
    let failure: unknown = null;
    await Promise.all(sources.map(async (s) => {
      try {
        next.set(pageKey(s.hostId, s.assistantId), await readCommunications(s.hostId, s.assistantId));
      } catch (e) {
        next.set(pageKey(s.hostId, s.assistantId), null);
        if (s.hostId === hostId && s.assistantId === assistant.id) failure = e;
      }
    }));
    setPages(next);
    setError(failure ? errorText(failure, t) : null);
    try {
      setRecent(await readRecent(hostId, assistant.id));
    } catch {
      setRecent(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sourcesKey` stands for the sources
  }, [sourcesKey, hostId, assistant.id, t]);
  useEffect(() => {
    if (!supported || !online) return;
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [supported, online, load]);
  const write = async (at: { hostId: string; assistantId: string; revision: number }, change: PaCommChange) => {
    setBusy(true);
    setError(null);
    try {
      await patchCommunications(at.hostId, at.assistantId, at.revision, change);
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      await load();
      setBusy(false);
    }
  };
  // 允许发送请求 (R2): one write with the contract's replay rules (./directorRequest), then the list read again.
  const sendRequest = async (patch: PaCommPatch) => {
    if (patch.change.kind !== "setDirectorRequest") return;
    const grantId = patch.change.grantId;
    setBusy(true);
    setError(null);
    setRequestNote(null);
    try {
      const out = await sendDirectorRequest((p) => patchCommunicationsExact(hostId, assistant.id, p), patch,
        async () => (await readCommunications(hostId, assistant.id)).items.find((g) => g.id === grantId) ?? null);
      if (out.kind === "done") setRequestNote(out.enabled && out.unchanged ? { grantId, kind: "unchanged" } : null);
      else if (out.kind === "unconfirmed") setRequestNote({ grantId, kind: "unconfirmed", patch: out.patch, code: out.code });
      else if (out.kind === "reread") setRequestNote({ grantId, kind: "reread", code: out.code });
      else if (out.kind === "upgrade") setRequestNote({ grantId, kind: "upgrade" });
      else setError(errorText(out.error, t));
    } finally {
      await load();
      setBusy(false);
    }
  };
  if (!supported) {
    return (
      <Section title={t("personal-assistants.contacts.title")} info={t("personal-assistants.contacts.info")}>
        <Notice tone="info"><span data-pa-contacts="upgrade">{t("personal-assistants.contacts.upgrade", { host: host?.label ?? hostId })}</span></Notice>
      </Section>
    );
  }
  const selfPage = pages.get(pageKey(hostId, assistant.id));
  const loaded = pages.size > 0;
  const peers = peerRows({ hostId, assistant }, everyone, hosts, pages);
  const selfInstance = host?.instanceId ?? null;
  const locked = readOnly || busy;
  const setSide = (peer: PeerRow, side: "outbound" | "inbound", enabled: boolean) => {
    const s = side === "outbound" ? peer.outbound : peer.inbound;
    const target = side === "outbound" ? { instanceId: peer.instanceId, assistantId: peer.assistantId } : { instanceId: selfInstance, assistantId: assistant.id };
    if (!s.editAt || !target.instanceId) return;
    void write(s.editAt, { kind: "setPeer", target: { instanceId: target.instanceId, assistantId: target.assistantId }, operations: ["note", "request"], enabled });
  };
  const selfAt = selfPage ? { hostId, assistantId: assistant.id, revision: selfPage.revision } : null;
  const wakeOn = hasWake(host, selfPage);
  latestSelf.current = selfAt;
  const writeSelf = (change: PaCommChange) => latestSelf.current && void write(latestSelf.current, change);
  return (
    <div data-pa-contacts="">
      {error && <ErrorNote>{error}</ErrorNote>}
      <WakeSection page={selfPage} host={host} hostId={hostId} assistantId={assistant.id} hosts={hosts} locked={locked || !selfAt} onChange={writeSelf} />
      <Section title={t("personal-assistants.contacts.peers")} info={t("personal-assistants.contacts.peersInfo")}>
        {!loaded ? <p className="py-2 text-xs text-subtle" role="status">{t("personal-assistants.rail.loading")}</p>
          : peers.length === 0 ? <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noPeers")}</p>
          : peers.map((peer) => <PeerLine key={`${peer.hostId}\n${peer.assistantId}`} selfHostId={hostId} onLinked={() => void load()} peer={peer} hosts={hosts} locked={locked} onSet={(side, on) => setSide(peer, side, on)} />)}
      </Section>
      <Section title={t("personal-assistants.contacts.directors")} info={t("personal-assistants.contacts.directorsInfo")}>
        <Directors page={selfPage} hostId={hostId} hosts={hosts} locked={locked || !selfAt} wake={wakeOn ? { selfInstance } : null}
          onChange={writeSelf}
          request={{
            selfInstance, note: requestNote, hostLabel: host?.label ?? hostId,
            // The page's revision not read yet: say so rather than doing nothing (review of bcab59035).
            onSet: (g, on) => {
              const patch = directorRequestWrite(latestSelf.current, g.id, on, newActionId);
              if (patch === "notReady") setError(t("personal-assistants.contacts.request.notReady"));
              else void sendRequest(patch);
            },
            onRetry: (patch) => void sendRequest(patch),
            onRefresh: () => { setRequestNote(null); void load(); },
          }} />
      </Section>
      <RecentSection recent={recent} hosts={hosts} everyone={everyone} onRefresh={() => void load()} />
    </div>
  );
}

function SideSwitch({ side, label, icon, aria, locked, onSet }: { side: PeerSide; label: string; icon: React.ReactNode; aria: string; locked: boolean; onSet(on: boolean): void }) {
  const { t } = useI18n();
  const note = side.state === "upgrade" ? t("personal-assistants.contacts.peerUpgrade") : side.state === "unknown" ? t("personal-assistants.contacts.peerUnknown") : side.state === "suspended" ? t("personal-assistants.contacts.suspended") : null;
  const unset = side.state === "unset";
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted" data-pa-contact-side={side.state}>
      {icon}
      {label}
      {note ? <span className="text-subtle" title={side.state === "unknown" ? t("personal-assistants.contacts.peerUnknownHint") : undefined}>· {note}</span>
        : <>
          {unset && <span className="text-subtle" title={t("personal-assistants.contacts.unsetHint")}>· {t("personal-assistants.contacts.unset")}</span>}
          <Toggle checked={side.state === "on"} disabled={locked || !side.editAt} label={aria} onChange={onSet} />
        </>}
    </span>
  );
}

function PeerLine({ selfHostId, peer, hosts, locked, onSet, onLinked }: { selfHostId: string; onLinked(): void; peer: PeerRow; hosts: readonly PaHost[]; locked: boolean; onSet(side: "outbound" | "inbound", on: boolean): void }) {
  const { t } = useI18n();
  // 已暂停 says why, under the row: one line per distinct reason (both sides often share one).
  const reasons: SuspendReason[] = [];
  for (const r of [peer.outbound.suspended, peer.inbound.suspended]) if (r && !reasons.some((x) => JSON.stringify(x) === JSON.stringify(r))) reasons.push(r);
  const byDefault = peer.outbound.byDefault && peer.inbound.byDefault && peer.outbound.state === "on" && peer.inbound.state === "on";
  return (
    <div className="-mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 last:border-b-0" data-pa-contact-peer={peer.assistantId}>
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
        <span className="truncate text-sm">{peer.name}</span>
        {peer.remote && <Tag title={t("personal-assistants.contacts.otherHost")}>{peer.hostLabel}</Tag>}
        {byDefault && <span className="text-xs text-subtle" title={t("personal-assistants.contacts.defaultHint")}>{t("personal-assistants.contacts.default")}</span>}
      </div>
      <SettingsGroup agents="none" source="host">
        <SideSwitch side={peer.outbound} label={t("personal-assistants.contacts.outbound")} icon={<Icon name="outbound" size="xs" />} aria={t("personal-assistants.contacts.outboundTo", { name: peer.name })} locked={locked} onSet={(on) => onSet("outbound", on)} />
        <SideSwitch side={peer.inbound} label={t("personal-assistants.contacts.inbound")} icon={<Icon name="inbound" size="xs" />} aria={t("personal-assistants.contacts.inboundFrom", { name: peer.name })} locked={locked} onSet={(on) => onSet("inbound", on)} />
      </SettingsGroup>
      {reasons.map((r) => <SuspendedNote key={JSON.stringify(r)} reason={r} hosts={hosts} />)}
      {peer.remote && <div className="flex w-full justify-end" data-pa-contact-owner-pair=""><OwnerPairAction a={selfHostId} b={peer.hostId} inline onLinked={onLinked} /></div>}
    </div>
  );
}

/** Why a side is 已暂停 (contactsModel suspendReason), and where to fix it when a host link decides. */
function SuspendedNote({ reason: r, hosts }: { reason: SuspendReason; hosts: readonly PaHost[] }) {
  const { t } = useI18n();
  if (r.kind !== "unseen") {
    const text = r.kind === "targetOff" ? t("personal-assistants.contacts.suspendedOff", { name: r.name }) : t("personal-assistants.contacts.suspendedGone", { name: r.name, home: r.home });
    return <p className="basis-full text-xs text-subtle" data-pa-contact-suspended={r.kind}>{text}</p>;
  }
  const home = hosts.find((h) => h.hostId === r.homeHostId);
  // The home host's own 主机互联 decides; it opens only on a connected host that has it.
  const blocked = !home?.online ? t("personal-assistants.contacts.openLinksOffline", { home: r.home })
    : home.featureSet && !home.featureSet.has(PEERS_FEATURE) ? t("personal-assistants.contacts.openLinksUnsupported", { home: r.home }) : null;
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle" data-pa-contact-suspended="unseen">
      <span className="min-w-0 [overflow-wrap:anywhere]">{t("personal-assistants.contacts.suspendedUnseen", { home: r.home, peer: r.peer, name: r.name })}</span>
      <InfoTip>{t("personal-assistants.contacts.suspendedUnseenInfo", { home: r.home, peer: r.peer, name: r.name })}</InfoTip>
      <ReasonButton className={btn({ size: "sm" })} reason={blocked} onClick={() => openPeerLinks(r.homeHostId, r.peerInstanceId)} data-pa-contact-open-links="">
        {t("personal-assistants.contacts.openLinks")}
      </ReasonButton>
    </div>
  );
}

interface RequestProps {
  selfInstance: string | null;
  note: RequestNote | null;
  /** The assistant's home host (an older cutex there is what to upgrade). */
  hostLabel: string;
  onSet(grant: PaCommGrant, on: boolean): void;
  /** Send the same request again (same action id and body). */
  onRetry(patch: PaCommPatch): void;
  onRefresh(): void;
}

function Directors({ page, hostId, hosts, locked, wake, onChange, request }: { page: PaCommPage | null | undefined; hostId: string; hosts: readonly PaHost[]; locked: boolean; wake: { selfInstance: string | null } | null; onChange(change: PaCommChange): void; request: RequestProps }) {
  const { t } = useI18n();
  const now = useNow(true);
  if (page === undefined) return <p className="py-2 text-xs text-subtle" role="status">{t("personal-assistants.rail.loading")}</p>;
  if (page === null) return null;
  const rows = directorRows(page, hostId, hosts, now);
  return (
    <>
      {rows.length === 0 && <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noDirectors")}</p>}
      {rows.map((r) => {
        // 消息唤醒 (r337): the row's preference in effect and where it comes from (a local Director: its project's rule).
        const project = wake ? localProjectOf(r.grant, wake.selfInstance) : null;
        const rw = wake ? rowWake(page, r.grant, project) : null;
        const w = rw ? { ...rw, projects: hosts.find((h) => h.hostId === hostId)?.projects ?? [] } : null;
        return <DirectorLine key={r.grant.id} row={r} now={now} locked={locked} wake={w} onChange={onChange} request={requestSwitchable(r.grant, request.selfInstance) ? request : null} />;
      })}
      {(() => {
        const guide = requestGuide(page, request.selfInstance, now);
        if (!guide) return null;
        const text = guide === "loading" ? t("personal-assistants.rail.loading") : guide === "restore" ? t("personal-assistants.contacts.request.restoreFirst") : t("personal-assistants.contacts.request.none");
        return <p className="py-2 text-xs text-subtle" role={guide === "loading" ? "status" : undefined} data-pa-director-request={guide}>{text}</p>;
      })()}
      <div className="-mx-4 border-t border-border px-4">
        <SettingRow agents="none" source="host" label={t("personal-assistants.contacts.ttl")} info={t("personal-assistants.contacts.ttlInfo")}>
          <Select<string> width="w-40" label={t("personal-assistants.contacts.ttl")} value={ttlKey(page.directorReplyPolicy.ttlDays)} disabled={locked}
            options={ttlChoices(page.directorReplyPolicy.ttlDays).map((d) => ({ value: ttlKey(d), label: ttlLabel(t, d) }))} onChange={(k) => onChange({ kind: "setDirectorReplyPolicy", ttlDays: ttlOf(k) })} />
        </SettingRow>
      </div>
    </>
  );
}

function DirectorLine({ row, now, locked, wake, onChange, request }: { row: DirectorRow; now: number; locked: boolean; wake: (RowWake & { projects: PaHost["projects"] }) | null; onChange(change: PaCommChange): void; request: RequestProps | null }) {
  const { t, locale } = useI18n();
  const g = row.grant;
  const revoked = g.state === "revoked";
  const note = request?.note?.grantId === g.id ? request.note : null;
  return (
    <div className={`-mx-4 flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 last:border-b-0 ${revoked ? "opacity-70" : ""}`} data-pa-contact-director={g.id} data-state={g.state}>
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="truncate">{row.name}</span>
          {row.projectName && <span className="truncate text-xs text-subtle">· {row.projectName}</span>}
          {row.remote && <Tag title={t("personal-assistants.contacts.otherHost")}>{row.hostLabel ?? t("personal-assistants.contacts.otherHost")}</Tag>}
          <Tag tone={g.source === "autoDirectorReply" ? undefined : "attention"}>{t(g.source === "autoDirectorReply" ? "personal-assistants.contacts.source.auto" : "personal-assistants.contacts.source.owner")}</Tag>
          {revoked && <Tag>{t("personal-assistants.contacts.revoked")}</Tag>}
          {g.state === "suspended" && <Tag tone="attention">{t("personal-assistants.contacts.suspended")}</Tag>}
        </div>
        {!revoked && (
          <div className="mt-0.5 text-xs text-subtle">
            <span title={g.expiresAt ? formatAbsolute(secs(g.expiresAt)) : undefined}>{g.expiresAt ? t("personal-assistants.contacts.expires", { at: formatAt(secs(g.expiresAt), now) }) : t("personal-assistants.contacts.ttl.untilRevoked")}</span>
            {" · "}
            <span title={g.lastUsedAt ? formatAbsolute(secs(g.lastUsedAt)) : undefined}>{g.lastUsedAt ? t("personal-assistants.contacts.lastUsed", { when: formatWhen(secs(g.lastUsedAt), now, locale) }) : t("personal-assistants.contacts.neverUsed")}</span>
          </div>
        )}
      </div>
      <SettingsGroup agents="none" source="host">
        {wake && !revoked && (
          <WakePicker wake={wake.wake} source={wake.source} projectName={(id) => wake.projects.find((p) => p.project_id === id)?.presentation.display_name || row.projectName || id}
            label={t("personal-assistants.contacts.wake.pickerFor", { name: row.name })} locked={locked}
            onPick={(w) => onChange({ kind: "setContactWake", grantId: g.id, wake: w })}
            onInherit={canInherit(wake) ? () => inheritWith(t, row.name, wake.wake, (w) => onChange({ kind: "setContactWake", grantId: g.id, wake: w })) : undefined} />
        )}
        {request && (
          <span className="flex items-center gap-1.5 text-xs text-muted" data-pa-director-request={requestOn(g) ? "on" : "off"}>
            {t("personal-assistants.contacts.request.label")}
            <InfoTip>{t("personal-assistants.contacts.request.info")}</InfoTip>
            <Toggle checked={requestOn(g)} disabled={locked} label={t("personal-assistants.contacts.request.labelFor", { name: row.name })} onChange={(on) => request.onSet(g, on)} />
          </span>
        )}
        {revoked
          ? <Button disabled={locked} title={t("personal-assistants.contacts.resumeHint")} onClick={() => onChange({ kind: "resumeDirectorAutoGrant", grantId: g.id })}>{t("personal-assistants.contacts.resume")}</Button>
          : <ArmedRemove label={t("personal-assistants.contacts.revoke")} armedLabel={t("personal-assistants.contacts.revokeArmed")} title={t("personal-assistants.contacts.revokeHint", { name: row.name })} disabled={locked} onRemove={() => onChange({ kind: "revoke", grantId: g.id })} />}
      </SettingsGroup>
      {request && note && <RequestNoteLine note={note} request={request} locked={locked} />}
    </div>
  );
}

/** Under a Director's row after an 允许发送请求 write: what is still needed. */
function RequestNoteLine({ note, request, locked }: { note: RequestNote; request: RequestProps; locked: boolean }) {
  const { t } = useI18n();
  const text = note.kind === "unchanged" ? t("personal-assistants.contacts.request.unchanged")
    : note.kind === "unconfirmed" ? t(note.code === "assistant_unavailable" ? "personal-assistants.contacts.request.unavailable" : "personal-assistants.contacts.request.unconfirmed")
    : note.kind === "upgrade" ? t("personal-assistants.contacts.request.upgrade", { host: request.hostLabel })
    : note.code === "action_conflict" ? t("personal-assistants.contacts.request.actionConflict") : t("personal-assistants.contacts.request.revisionConflict");
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-warn-text" role="status" data-pa-director-request-note={note.kind}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      {note.kind === "unconfirmed" && <Button disabled={locked} onClick={() => request.onRetry(note.patch)}>{t("personal-assistants.contacts.request.retry")}</Button>}
      {note.kind === "unchanged" && <Button disabled={locked} onClick={request.onRefresh}>{t("personal-assistants.contacts.request.refresh")}</Button>}
    </div>
  );
}

/** 消息唤醒: the global switch, the default, each local project's rule and each @-granted member's (r337). */
function WakeSection({ page, host, hostId, assistantId, hosts, locked, onChange }: { page: PaCommPage | null | undefined; host: PaHost | undefined; hostId: string; assistantId: string; hosts: readonly PaHost[]; locked: boolean; onChange(change: PaCommChange): void }) {
  const { t } = useI18n();
  const reveal = usePaWakeReveal(hostId, assistantId);
  const doc = useOwnerDocument();
  const ready = page !== undefined;
  useEffect(() => {
    if (!reveal || !ready) return;
    doc.getElementById("pa-contacts-wake")?.scrollIntoView({ block: "start" });
    takePaWakeReveal();
  }, [reveal, ready, doc]);
  if (page === undefined) return null;
  // An older host: hidden, with why (no feature, or a page without the fields).
  if (!host?.featureSet?.has(PA_MESSAGE_WAKE_FEATURE) || !hasWake(host, page)) {
    if (page === null) return null;
    return (
      <Section id="pa-contacts-wake" title={t("personal-assistants.contacts.wake.title")} info={t("personal-assistants.contacts.wake.info")}>
        <Notice tone="info"><span data-pa-wake="upgrade">{t("personal-assistants.contacts.wake.upgrade", { host: host?.label ?? hostId })}</span></Notice>
      </Section>
    );
  }
  const p = page!;
  const on = p.wakeOnMessage === true;
  const projects = projectWakeRows(p, host);
  const members = memberWakeRows(p, hosts);
  const projectName = (id: string) => projects.find((r) => r.projectId === id)?.name ?? id;
  return (
    <div data-pa-wake={on ? "on" : "off"}>
      <Section id="pa-contacts-wake" title={t("personal-assistants.contacts.wake.title")} info={t("personal-assistants.contacts.wake.info")}>
        <SettingRow agents="none" source="host" label={t("personal-assistants.contacts.wake.switch")} info={t("personal-assistants.contacts.wake.switchInfo")}>
          <Toggle checked={on} disabled={locked} label={t("personal-assistants.contacts.wake.switch")} onChange={(enabled) => onChange({ kind: "setWakeOnMessage", enabled })} />
        </SettingRow>
        {!on && <p className="pb-2 text-xs text-subtle" data-pa-wake-off="">{t("personal-assistants.contacts.wake.offNote")}</p>}
        <SettingRow agents="none" source="host" label={t("personal-assistants.contacts.wake.default")} info={t("personal-assistants.contacts.wake.defaultInfo")}>
          <span className="text-sm text-muted" data-pa-wake-default="">{wakeText(t, p.defaultWake ?? DEFAULT_WAKE)}</span>
        </SettingRow>
      </Section>
      <Section sub title={t("personal-assistants.contacts.wake.projects")} info={t("personal-assistants.contacts.wake.projectsInfo")}>
        {projects.length === 0 ? <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.wake.noProjects")}</p>
          : projects.map((r) => (
            <WakeLine key={r.projectId} name={r.name} data={{ "data-pa-wake-project": r.projectId }}>
              <WakePicker wake={r.wake} source={r.own ? { kind: "own" } : { kind: "default" }} projectName={projectName} ownLabel={t("personal-assistants.contacts.wake.source.project")}
                label={t("personal-assistants.contacts.wake.pickerFor", { name: r.name })} locked={locked}
                onPick={(wake) => onChange({ kind: "setProjectWake", projectId: r.projectId, wake })}
                inheritHint={t("personal-assistants.contacts.wake.inheritHintProject")}
                onInherit={r.clearable ? () => inheritWith(t, r.name, r.wake, (wake) => onChange({ kind: "setProjectWake", projectId: r.projectId, wake })) : undefined} />
            </WakeLine>
          ))}
      </Section>
      <Section sub title={t("personal-assistants.contacts.wake.members")} info={t("personal-assistants.contacts.wake.membersInfo")}>
        {members.length === 0 ? <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.wake.noMembers")}</p>
          : members.map((m) => (
            <WakeLine key={m.grantId} name={m.name} tag={m.hostId === hostId ? undefined : m.hostLabel} data={{ "data-pa-wake-member": m.grantId }}>
              <WakePicker wake={m.wake} source={m.source} projectName={projectName} label={t("personal-assistants.contacts.wake.pickerFor", { name: m.name })} locked={locked}
                onPick={(wake) => onChange({ kind: "setContactWake", grantId: m.grantId, wake })}
                onInherit={canInherit(m) ? () => inheritWith(t, m.name, m.wake, (wake) => onChange({ kind: "setContactWake", grantId: m.grantId, wake })) : undefined} />
            </WakeLine>
          ))}
      </Section>
    </div>
  );
}

function WakeLine({ name, tag, data, children }: { name: string; tag?: string; data: Record<string, string>; children: React.ReactNode }) {
  return (
    <div className="-mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 last:border-b-0" {...data}>
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
        <span className="truncate text-sm">{name}</span>
        {tag && <Tag>{tag}</Tag>}
      </div>
      <SettingsGroup agents="none" source="host">{children}</SettingsGroup>
    </div>
  );
}

/** 立即叫醒 / 合并 N 分钟 / 不叫醒, and where the value in effect comes from. */
/** 改回继承: clear the own setting now; 撤销 sets it back (not irreversible: no confirmation, owner 2026-12-05). */
function inheritWith(t: T, name: string, saved: PaWake, set: (wake: PaWake | null) => void): void {
  set(null);
  offerUndo(t("personal-assistants.contacts.wake.inheritDone", { name }), () => set(saved));
}

function WakePicker({ wake, source, projectName, ownLabel, label, locked, onPick, onInherit, inheritHint }: { wake: PaWake; source: WakeSource; projectName(id: string): string; ownLabel?: string; label: string; locked: boolean; onPick(wake: PaWake): void; onInherit?: () => void; inheritHint?: string }) {
  const { t } = useI18n();
  const from = source.kind === "default" ? t("personal-assistants.contacts.wake.source.default")
    : source.kind === "project" ? t("personal-assistants.contacts.wake.source.fromProject", { project: projectName(source.projectId) })
    : source.kind === "code" ? source.code
    : ownLabel ?? t("personal-assistants.contacts.wake.source.own");
  return (
    <span className="flex items-center gap-1.5 text-xs" data-pa-wake-picker={wakeKey(wake)} data-pa-wake-source={source.kind}>
      <span className="text-subtle" title={t("personal-assistants.contacts.wake.sourceHint")}>{from}</span>
      <Select<string> width="w-40" label={label} value={wakeKey(wake)} disabled={locked}
        options={wakeChoices(wake).map((w) => ({ value: wakeKey(w), label: wakeText(t, w) }))} onChange={(k) => onPick(wakeOf(k))} />
      {onInherit && (
        <span data-pa-wake-inherit="">
          <Button disabled={locked} title={inheritHint ?? t("personal-assistants.contacts.wake.inheritHint")} onClick={onInherit}>{t("personal-assistants.contacts.wake.inherit")}</Button>
        </span>
      )}
    </span>
  );
}

const RECEIPT_TONE: Record<string, "attention" | undefined> ={ blocked: "attention", declined: "attention" };

function RecentSection({ recent, hosts, everyone, onRefresh }: { recent: PaCommRecent[] | null | undefined; hosts: readonly PaHost[]; everyone: Parameters<typeof refName>[2]; onRefresh(): void }) {
  const { t, locale } = useI18n();
  const now = useNow(true);
  return (
    <Section title={t("personal-assistants.contacts.recent")} info={t("personal-assistants.contacts.recentInfo")}
      actions={<IconButton label={t("personal-assistants.contacts.refresh")} onClick={onRefresh}><Icon name="refresh" /></IconButton>}>
      {recent === null && <p className="py-2 text-xs text-subtle" data-pa-contacts-recent="unsupported">{t("personal-assistants.contacts.recentUnsupported")}</p>}
      {recent && recent.length === 0 && <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noRecent")}</p>}
      {recent?.map((m) => {
        const who = refName(m.peer, hosts, everyone);
        return (
          <div key={m.communicationId} className="-mx-4 flex items-start gap-2 border-b border-border px-4 py-1.5 last:border-b-0" data-pa-contact-message={m.communicationId}>
            {m.direction === "outbound" ? <Icon name="outbound" className="mt-0.5 shrink-0 text-subtle" label={t("personal-assistants.contacts.sent")} /> : <Icon name="inbound" className="mt-0.5 shrink-0 text-accent" label={t("personal-assistants.contacts.received")} />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium">{who.name}</span>
                <span className="text-subtle">· {who.hostLabel ?? t("personal-assistants.contacts.otherHost")}</span>
                <span className="text-subtle">· {t(`personal-assistants.contacts.kind.${m.kind}` as MessageKey)}</span>
                <span className="ml-auto shrink-0 text-subtle" title={formatAbsolute(secs(m.updatedAt))}>{formatWhen(secs(m.updatedAt), now, locale)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {(() => { const summary = paSummaryText(t, m.summary); return <p className="min-w-0 flex-1 truncate text-xs text-muted" title={summary}>{summary}</p>; })()}
                <Tag tone={RECEIPT_TONE[m.state]}>{t(`personal-assistants.contacts.receipt.${m.state}` as MessageKey)}</Tag>
              </div>
            </div>
          </div>
        );
      })}
    </Section>
  );
}

/** cutex's default title for a communication (English, or the older Chinese one) in the owner's language; an author's own title as written. */
const PA_SUMMARY = { paCommunication: "paSummary.paCommunication", directorNote: "paSummary.directorNote", directorReply: "paSummary.directorReply" } as const;
function paSummaryText(t: (key: MessageKey) => string, summary: string): string {
  const known = paDefaultSummary(summary);
  return known ? t(PA_SUMMARY[known]) : summary;
}
