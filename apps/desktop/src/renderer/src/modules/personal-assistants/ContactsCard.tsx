// 联络 (owner 2026-12-02; contract v1 .claude/reports/pa-communications-contract-20261202.md): one assistant's messaging
// with other assistants and Directors, a management tab of the 个人助理 Shelf (设置's 联络 row opens it: one place).
// - {{assistant}}之间: every other assistant, a switch per direction (可以发给它 is set on this assistant's home; 它可以发来
//   on the peer's home, read from there). Same-owner pairs are on both ways by default; another host is named; a peer
//   whose host lacks the capability says 需要主机升级, one whose host is not connected 暂不可查.
// - 可以回复它的{{director}}: each Director that may reply, where the right came from, when it ends, last use; 撤销, and
//   恢复 for one revoked (only the owner restores it).
// - 自动回复权限的有效期 (default 7 days).
// - 最近互发: summary and receipt only (proposed route; a host without it says so).
// A home host without the capability: 需要主机升级. Explanations sit behind ⓘ. Writes are never shown before the host
// confirms them.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, RefreshCw } from "lucide-react";
import type { PaCommChange, PaCommPage, PaCommRecent } from "../../../../shared/paContacts";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { Button, ErrorNote, IconButton, Notice, Section, Select, SettingRow, SettingsGroup, Toggle } from "../../components/settings/Form";
import { ArmedRemove } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { usePa } from "../../lib/personalAssistantStore";
import { formatAbsolute, formatAt, formatWhen, useNow } from "../../lib/time";
import { codeOf, COMM_ERROR_CODES, directorRows, hasCommunications, pageKey, peerRows, refName, ttlChoices, ttlKey, ttlOf, type DirectorRow, type PeerRow, type PeerSide } from "./contactsModel";
import { patchCommunications, readCommunications, readRecent } from "./contactsIo";
import { paErrorText, type PaHost } from "./paHooks";
import { allAssistants } from "./todayModel";

type T = ReturnType<typeof useI18n>["t"];
const POLL_MS = 30_000;
const secs = (iso: string) => Date.parse(iso) / 1000;

function errorText(e: unknown, t: T): string {
  const code = codeOf(e);
  return code && (COMM_ERROR_CODES as readonly string[]).includes(code) ? t(`personal-assistants.contacts.error.${code}` as MessageKey) : paErrorText(e, t);
}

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
  return (
    <div data-pa-contacts="">
      {error && <ErrorNote>{error}</ErrorNote>}
      <Section title={t("personal-assistants.contacts.peers")} info={t("personal-assistants.contacts.peersInfo")}>
        {!loaded ? <p className="py-2 text-xs text-subtle" role="status">{t("personal-assistants.rail.loading")}</p>
          : peers.length === 0 ? <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noPeers")}</p>
          : peers.map((peer) => <PeerLine key={`${peer.hostId}\n${peer.assistantId}`} peer={peer} locked={locked} onSet={(side, on) => setSide(peer, side, on)} />)}
      </Section>
      <Section title={t("personal-assistants.contacts.directors")} info={t("personal-assistants.contacts.directorsInfo")}>
        <Directors page={selfPage} hostId={hostId} hosts={hosts} locked={locked || !selfAt}
          onChange={(change) => selfAt && void write(selfAt, change)} />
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

function PeerLine({ peer, locked, onSet }: { peer: PeerRow; locked: boolean; onSet(side: "outbound" | "inbound", on: boolean): void }) {
  const { t } = useI18n();
  const byDefault = peer.outbound.byDefault && peer.inbound.byDefault && peer.outbound.state === "on" && peer.inbound.state === "on";
  return (
    <div className="-mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 last:border-b-0" data-pa-contact-peer={peer.assistantId}>
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
        <span className="truncate text-sm">{peer.name}</span>
        {peer.remote && <Tag title={t("personal-assistants.contacts.otherHost")}>{peer.hostLabel}</Tag>}
        {byDefault && <span className="text-xs text-subtle" title={t("personal-assistants.contacts.defaultHint")}>{t("personal-assistants.contacts.default")}</span>}
      </div>
      <SettingsGroup agents="none" source="host">
        <SideSwitch side={peer.outbound} label={t("personal-assistants.contacts.outbound")} icon={<ArrowUpRight size={12} aria-hidden />} aria={t("personal-assistants.contacts.outboundTo", { name: peer.name })} locked={locked} onSet={(on) => onSet("outbound", on)} />
        <SideSwitch side={peer.inbound} label={t("personal-assistants.contacts.inbound")} icon={<ArrowDownLeft size={12} aria-hidden />} aria={t("personal-assistants.contacts.inboundFrom", { name: peer.name })} locked={locked} onSet={(on) => onSet("inbound", on)} />
      </SettingsGroup>
    </div>
  );
}

function Directors({ page, hostId, hosts, locked, onChange }: { page: PaCommPage | null | undefined; hostId: string; hosts: readonly PaHost[]; locked: boolean; onChange(change: PaCommChange): void }) {
  const { t } = useI18n();
  const now = useNow(true);
  if (page === undefined) return <p className="py-2 text-xs text-subtle" role="status">{t("personal-assistants.rail.loading")}</p>;
  if (page === null) return null;
  const rows = directorRows(page, hostId, hosts, now);
  return (
    <>
      {rows.length === 0 && <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noDirectors")}</p>}
      {rows.map((r) => <DirectorLine key={r.grant.id} row={r} now={now} locked={locked} onChange={onChange} />)}
      <div className="-mx-4 border-t border-border px-4">
        <SettingRow agents="none" source="host" label={t("personal-assistants.contacts.ttl")} info={t("personal-assistants.contacts.ttlInfo")}>
          <Select<string> width="w-40" label={t("personal-assistants.contacts.ttl")} value={ttlKey(page.directorReplyPolicy.ttlDays)} disabled={locked}
            options={ttlChoices(page.directorReplyPolicy.ttlDays).map((d) => ({ value: ttlKey(d), label: ttlLabel(t, d) }))} onChange={(k) => onChange({ kind: "setDirectorReplyPolicy", ttlDays: ttlOf(k) })} />
        </SettingRow>
      </div>
    </>
  );
}

function DirectorLine({ row, now, locked, onChange }: { row: DirectorRow; now: number; locked: boolean; onChange(change: PaCommChange): void }) {
  const { t, locale } = useI18n();
  const g = row.grant;
  const revoked = g.state === "revoked";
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
        {revoked
          ? <Button disabled={locked} title={t("personal-assistants.contacts.resumeHint")} onClick={() => onChange({ kind: "resumeDirectorAutoGrant", grantId: g.id })}>{t("personal-assistants.contacts.resume")}</Button>
          : <ArmedRemove label={t("personal-assistants.contacts.revoke")} armedLabel={t("personal-assistants.contacts.revokeArmed")} title={t("personal-assistants.contacts.revokeHint", { name: row.name })} disabled={locked} onRemove={() => onChange({ kind: "revoke", grantId: g.id })} />}
      </SettingsGroup>
    </div>
  );
}

const RECEIPT_TONE: Record<string, "attention" | undefined> = { blocked: "attention", declined: "attention" };

function RecentSection({ recent, hosts, everyone, onRefresh }: { recent: PaCommRecent[] | null | undefined; hosts: readonly PaHost[]; everyone: Parameters<typeof refName>[2]; onRefresh(): void }) {
  const { t, locale } = useI18n();
  const now = useNow(true);
  return (
    <Section title={t("personal-assistants.contacts.recent")} info={t("personal-assistants.contacts.recentInfo")}
      actions={<IconButton label={t("personal-assistants.contacts.refresh")} onClick={onRefresh}><RefreshCw size={13} /></IconButton>}>
      {recent === null && <p className="py-2 text-xs text-subtle" data-pa-contacts-recent="unsupported">{t("personal-assistants.contacts.recentUnsupported")}</p>}
      {recent && recent.length === 0 && <p className="py-2 text-xs text-subtle">{t("personal-assistants.contacts.noRecent")}</p>}
      {recent?.map((m) => {
        const who = refName(m.peer, hosts, everyone);
        return (
          <div key={m.communicationId} className="-mx-4 flex items-start gap-2 border-b border-border px-4 py-1.5 last:border-b-0" data-pa-contact-message={m.communicationId}>
            {m.direction === "outbound" ? <ArrowUpRight size={13} className="mt-0.5 shrink-0 text-subtle" aria-label={t("personal-assistants.contacts.sent")} /> : <ArrowDownLeft size={13} className="mt-0.5 shrink-0 text-accent" aria-label={t("personal-assistants.contacts.received")} />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium">{who.name}</span>
                <span className="text-subtle">· {who.hostLabel ?? t("personal-assistants.contacts.otherHost")}</span>
                <span className="text-subtle">· {t(`personal-assistants.contacts.kind.${m.kind}` as MessageKey)}</span>
                <span className="ml-auto shrink-0 text-subtle" title={formatAbsolute(secs(m.updatedAt))}>{formatWhen(secs(m.updatedAt), now, locale)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <p className="min-w-0 flex-1 truncate text-xs text-muted" title={m.summary}>{m.summary}</p>
                <Tag tone={RECEIPT_TONE[m.state]}>{t(`personal-assistants.contacts.receipt.${m.state}` as MessageKey)}</Tag>
              </div>
            </div>
          </div>
        );
      })}
    </Section>
  );
}
