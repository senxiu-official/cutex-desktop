import { useSettingsCard } from "../../lib/settingsDrafts";
import { isImeComposing } from "../../lib/ime";
// Settings → 接入: 监听地址 + 配对设备 + CORS (cutex `listen-settings` / `device-pairing`,
// docs/research/cutex-mobile-api.md §1, §2): which addresses the connected cutex's Management API
// listens on and the browser CORS allow-list. A host with cutex `users` adds and manages devices in its
// 设备 list (modules/users/AddDevice.tsx, one 添加设备 for every route); only an older host keeps 配对设备
// here: a one-time code (QR) and its token list (named by lib/deviceNames; cutex `client-token-rename`: a
// pencil renames one, TokenName.tsx).
// Everything is host-side state read / written over the daemon API; no token is ever shown here
// except the one-time pairing code.
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Lock, Smartphone } from "lucide-react";
import type { ClientTokenView, GlobalSettings, ListenEntry, PairingCodeView } from "../../../../shared/ipc";
import { MaskedAddress } from "../MaskedAddress";
import { RenameTokenButton, TokenTitle } from "./TokenName";
import { CLIENT_TOKEN_RENAME_FEATURE } from "../../lib/deviceNames";
import { useI18n, type MessageKey } from "../../i18n";
import {
  checkCorsOrigin,
  checkListenEntry,
  entryAddress,
  entryStatus,
  LISTEN_FEATURE,
  needsPairingBanner,
  needsRestart,
  newTokens,
  readListenSettings,
  secondsLeft,
  sortTokens,
  tokenName,
  unixSeconds,
} from "../../lib/remoteAccess";
import { formatWhen, useClock } from "../../lib/time";
import { OwnerCodeWarning, PairingCard, PairScope } from "./PairingParts";
import { useApp } from "../../store";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { ListPreview } from "../ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../ListSubPage";
import { ListPager } from "../ListPager";
import { InPlaceList } from "./InPlaceList";
import { AddButton, ArmedRemove, Button, EmptyState, ErrorNote, ListRow, Loading, NeedsHostCapability, Notice, RefreshButton, RemoveButton, ResetButton, Section, TextInput, SettingsGroup } from "./Form";
import { offerUndo } from "../../lib/undoToast";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { USERS_FEATURE, accessRefusalOf, DEVICE_SCOPE_FEATURE, OWNER_DEVICE_NOTICE_FEATURE, type DeviceScope } from "../../../../shared/users";
import { accessRefusalText, useOwnerLocalLock } from "./OwnerDevices";
import { useHostScope } from "../../lib/useHostScope";
import { useHostData } from "../../lib/useHostScope";
import { Tag } from "../../components/Tag";
import { apiFor } from "../../bridge";
import { promptDialog } from "../../lib/contextMenu";
import { useSettingsRisk } from "../../lib/useSettingsRisk";
import { addedSettingsTargets, confirmSettingsRisk, settingsRiskFingerprint, widenedListenTargets } from "../../lib/settingsRisk";
import { settingsRiskText as riskText } from "../../lib/settingsRiskText";
import { useTargetHostLabel } from "../../lib/targetHost";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Daemons (baseUrl · hostId) whose listen list changed since they started: "重启后生效" survives leaving the page. */
const restartPending = new Set<string>();
const POLL_MS = 3000;
const PLATFORMS: ReadonlySet<string> = new Set(["android", "ios", "web", "other"]);
/** Pairing / revoking changes `remoteAccess` counts in `/v2/settings`: the 远程访问 banner re-reads. */
const tokenListeners = new Set<() => void>();
const tokensChanged = () => tokenListeners.forEach((fn) => fn());

/** The target host's connection (Settings → 远程访问 of the picked host). */
function useDaemonKey(): string | null {
  const daemon = useHostData(useTargetHostId())?.daemon ?? { kind: "unreachable" as const };
  return daemon.kind === "connected" ? `${daemon.baseUrl}·${daemon.hostId}` : null;
}

/** `/v2/settings` for these sections: load, reload, patch (keeps `restartRequired`). */
function useListenSettings(key: string | null) {
  const hostId = useTargetHostId();
  const gate = useSettingsRisk(key);
  const epoch = useApp(s => s.hosts?.hosts.find(host => host.id === hostId)?.conn?.epoch);
  const connection = settingsRiskFingerprint(useHostData(hostId)?.daemon);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false), reads = useRef(0);
  const requestOwner = useRef(0);
  const [restart, setRestart] = useState(false);
  const load = useCallback(() => {
    const valid = gate.capture();
    const request = ++reads.current;
    setError(null);
    apiFor(hostId).getSettings().then(next => { if (valid() && request === reads.current) setSettings(next); }, (e: unknown) => { if (valid() && request === reads.current) setError(errorText(e)); });
  }, [hostId, key, gate, epoch, connection]);
  useEffect(() => {
    requestOwner.current += 1; reads.current += 1;
    setSettings(null);
    setBusy(false); writing.current = false;
    setRestart(key !== null && restartPending.has(key));
    if (!key) return () => { requestOwner.current += 1; reads.current += 1; };
    load();
    tokenListeners.add(load);
    return () => { requestOwner.current += 1; reads.current += 1; tokenListeners.delete(load); };
  }, [key, load]);
  const patch = async (p: Partial<GlobalSettings>, guard?: { expected: GlobalSettings | null; valid(): boolean }) => {
    if (writing.current || (guard && !guard.valid())) return false;
    const valid = gate.capture();
    const owner = ++requestOwner.current;
    writing.current = true; reads.current += 1;
    setBusy(true);
    setError(null);
    try {
      if (guard) {
        const current = await apiFor(hostId).getSettings();
        if (!valid() || !guard.valid()) return false;
        if (settingsRiskFingerprint(listenRiskState(current)) !== settingsRiskFingerprint(listenRiskState(guard.expected))) {
          setSettings(current); setError(riskText("settingsRisk.changed")); return false;
        }
      }
      if (!valid() || (guard && !guard.valid())) return false;
      const next = await apiFor(hostId).patchSettings(p);
      if (!valid()) return false;
      setSettings(next);
      if (needsRestart(next.restartRequired) && key) {
        restartPending.add(key);
        setRestart(true);
      }
      return true;
    } catch (e) {
      if (valid()) setError(errorText(e));
      return false;
    } finally {
      if (requestOwner.current === owner) { writing.current = false; setBusy(false); }
    }
  };
  return { settings, error, busy, restart, load, patch };
}

const listenRiskState = (settings: GlobalSettings | null) => {
  const view = readListenSettings(settings);
  return view && [view.list, settings?.managementListenDefault, view.error, view.cors, view.corsDefault];
};

async function applyRemoteRisk(_hostId: string, settings: GlobalSettings | null, change: Partial<GlobalSettings>, valid: () => boolean,
  patch: (change: Partial<GlobalSettings>, guard?: { expected: GlobalSettings | null; valid(): boolean }) => Promise<boolean>, onError: (message: string | null) => void): Promise<boolean> {
  if (!valid()) return false;
  try {
    return await patch(change, { expected: settings, valid });
  } catch (error) { if (valid()) onError(String(error)); return false; }
}

const KIND_KEYS: Record<string, MessageKey> = {
  loopback: "remote.kind.loopback",
  tailscale: "remote.kind.tailscale",
  address: "remote.kind.address",
  wildcard: "remote.kind.wildcard",
};

function ListenRow({ row, active, canRemove, busy, onRemove }: { row: ListenEntry; active: readonly string[]; canRemove: boolean; busy: boolean; onRemove(): void }) {
  const { t } = useI18n();
  const status = entryStatus(row, active);
  const dot = status === "active" ? "bg-ok" : status === "inactive" ? "bg-subtle/40" : "bg-accent/60";
  const warning = row.kind === "wildcard" ? t("remote.warn.wildcard") : row.warning;
  return (
    <SettingsGroup agents="hostRestart" source="host"><ListRow
      leading={<span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />}
      title={<span className="font-mono text-xs">{entryAddress(row)}</span>}
      detail={
        <>
          {KIND_KEYS[row.kind] ? t(KIND_KEYS[row.kind]!) : row.kind}
          {status && ` · ${t(status === "active" ? "remote.status.active" : "remote.status.inactive")}`}
        </>
      }
      below={warning ? <p className="pb-0.5 pl-[18px] text-xs text-warn">{warning}</p> : undefined}
      actions={canRemove ? <ArmedRemove title={t("remote.remove")} disabled={busy} onRemove={onRemove} /> : <span className="text-caption/[inherit] text-subtle" title={t("remote.keepLoopbackHint")}>{t("remote.required")}</span>}
    /></SettingsGroup>
  );
}

export function RemoteAccessSection() {
  const { t } = useI18n();
  const key = useDaemonKey();
  const { settings, error, busy, restart, load, patch } = useListenSettings(key);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const hostId = useTargetHostId(), host = useTargetHostLabel();
  const inputScope = useRef({ draft, hostId }); inputScope.current = { draft, hostId };
  const gate = useSettingsRisk([listenRiskState(settings), draft, adding]);
  if (!key) return null;
  const view = readListenSettings(settings);
  const list = view?.list ?? [];
  const anchors = view?.rows.filter((r) => r.kind === "loopback" || r.kind === "wildcard") ?? [];
  const hasTailscale = view?.rows.some((r) => r.kind === "tailscale") ?? false;
  const changeListen = async (next: string[] | null) => {
    if (busy || confirming || !view) return false;
    const valid = gate.capture();
    const defaultPort = view.rows.find(row => !/:\d+$/.test(row.entry)
      || (!row.entry.startsWith("[") && row.entry.split(":").length > 2))?.port;
    const widened = widenedListenTargets(view.error ? [] : list, next ?? settings?.managementListenDefault ?? ["127.0.0.1"], defaultPort);
    if (widened.length) {
      const target = host === "—" ? hostId : host;
      setConfirming(true);
      try {
        const result = await confirmSettingsRisk(target, () => promptDialog(riskText("settingsRisk.listen"), "", {
          placeholder: target, expect: target, hint: riskText("settingsRisk.listenHint", { host, target, targets: widened.join(" · ") }),
        }), valid);
        if (result !== "confirmed") {
          if (result !== "cancelled") setProblem(riskText(result === "changed" ? "settingsRisk.changed" : "settingsRisk.typeMismatch"));
          return false;
        }
        return await applyRemoteRisk(hostId, settings, { managementListen: next }, valid, patch, setProblem);
      } finally { setConfirming(false); }
    }
    return patch({ managementListen: next });
  };
  const add = (input: string) => {
    const r = checkListenEntry(input, list);
    if (!r.ok) return setProblem(t(`remote.problem.${r.problem}` as MessageKey));
    setProblem(null);
    const inputDraft = draft;
    void changeListen([...list, r.entry]).then(ok => {
      if (ok && inputScope.current.draft === inputDraft && inputScope.current.hostId === hostId) { setDraft(""); setAdding(false); }
    });
  };
  const remove = (row: ListenEntry) => void patch({ managementListen: list.filter((e) => e.trim() !== row.entry) });
  return (
    <Section
      title={t("remote.title")}
      hint={t("remote.hint")}
      actions={
        <>
          <RefreshButton onClick={load} disabled={busy} />
          <SettingsGroup agents="hostRestart" source="host"><AddButton disabled={busy || !view || hasTailscale} title={hasTailscale ? t("remote.tailscaleExists") : undefined} onClick={() => add("tailscale")}>
            {t("remote.addTailscale")}
          </AddButton></SettingsGroup>
          <SettingsGroup agents="hostRestart" source="host"><AddButton disabled={busy || !view || adding} onClick={() => setAdding(true)}>
            {t("remote.addAddress")}
          </AddButton></SettingsGroup>
        </>
      }
    >
      {!settings && !error && <Loading rows={2} />}
      {settings && !view && <Notice tone="info"><NeedsHostCapability text={t("modules.needsUpgrade")} capability={LISTEN_FEATURE} /></Notice>}
      {restart && <Notice>{t("remote.restartRequired")}</Notice>}
      {view && needsPairingBanner(view) && <Notice>{t("remote.noTokens")}</Notice>}
      {view?.error && (
        <div className="flex items-center gap-2">
          <ErrorNote>{t("remote.invalidStored", { error: view.error })}</ErrorNote>
          <ResetButton title={t("remote.resetDefault")} disabled={busy || confirming} onClick={() => void changeListen(null)} />
        </div>
      )}
      {view?.rows.map((row) => (
        <ListenRow key={row.entry} row={row} active={view.activeRemote} busy={busy} canRemove={!(anchors.length === 1 && anchors[0] === row)} onRemove={() => remove(row)} />
      ))}
      {adding && (
        <SettingsGroup agents="hostRestart" source="host"><div className="-mx-4 border-b border-border bg-surface-2/40 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <TextInput
              mono
              width="w-72"
              label={t("remote.addAddress")}
              value={draft}
              placeholder="100.64.0.7 · 192.0.2.20:24270 · [fd7a::1]"
              onChange={(v) => (setDraft(v), setProblem(null))}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === "Enter") add(draft);
                if (e.key === "Escape") setAdding(false);
              }}
            />
            <Button primary disabled={busy || !draft.trim()} onClick={() => add(draft)}>
              {t("remote.add")}
            </Button>
            <Button onClick={() => (setAdding(false), setProblem(null), setDraft(""))}>{t("dialog.cancel")}</Button>
          </div>
          <p className={`mt-1 text-xs ${problem ? "text-danger" : "text-subtle"}`}>{problem ?? t("remote.addHint")}</p>
        </div></SettingsGroup>
      )}
      {view && (
        <div className="flex items-center gap-2 border-t border-border py-2 text-xs text-subtle first:border-t-0">
          <span>{t("remote.listeningNow")}</span>
          <span className="min-w-0 flex-1 truncate font-mono">{view.activeRemote.length ? view.activeRemote.join(" · ") : t("remote.loopbackOnly")}</span>
          {!view.isDefault && (
            <SettingsGroup agents="hostRestart" source="host"><button className="rounded text-accent hover:underline disabled:opacity-40" disabled={busy || confirming} onClick={() => void changeListen(null)}>
              {t("remote.resetDefault")}
            </button></SettingsGroup>
          )}
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {!adding && problem && <ErrorNote>{problem}</ErrorNote>}
    </Section>
  );
}

/** Browser / Capacitor Origin allow-list (applies at once). */
export function CorsSection() {
  const { t } = useI18n();
  const key = useDaemonKey();
  const { settings, error, busy, patch } = useListenSettings(key);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const hostId = useTargetHostId(), host = useTargetHostLabel();
  const inputScope = useRef({ draft, hostId }); inputScope.current = { draft, hostId };
  const gate = useSettingsRisk([listenRiskState(settings), draft]);
  const view = readListenSettings(settings);
  if (!key || (settings && !view)) return null;
  const changeCors = async (next: string[] | null) => {
    if (!view || busy || confirming) return false;
    const widened = addedSettingsTargets(view.cors, next ?? view.corsDefault);
    if (!widened.length) return patch({ managementCorsOrigins: next });
    const valid = gate.capture(), target = host === "—" ? hostId : host;
    setConfirming(true);
    try {
      const result = await confirmSettingsRisk(target, () => promptDialog(riskText("settingsRisk.cors"), "", {
        placeholder: target, expect: target, hint: riskText("settingsRisk.corsHint", { host, target, targets: widened.join(" · ") }),
      }), valid);
      if (result !== "confirmed") {
        if (result !== "cancelled") setProblem(riskText(result === "changed" ? "settingsRisk.changed" : "settingsRisk.typeMismatch"));
        return false;
      }
      return await applyRemoteRisk(hostId, settings, { managementCorsOrigins: next }, valid, patch, setProblem);
    } finally { setConfirming(false); }
  };
  const add = () => {
    if (!view) return;
    const r = checkCorsOrigin(draft, view.cors);
    if (!r.ok) return setProblem(t(`remote.cors.problem.${r.problem}` as MessageKey));
    setProblem(null);
    const inputDraft = draft;
    void changeCors([...view.cors, r.origin]).then(ok => {
      if (ok && inputScope.current.draft === inputDraft && inputScope.current.hostId === hostId) setDraft("");
    });
  };
  return (
    <Section
      title={t("remote.cors.title")}
      hint={t("remote.cors.hint")}
      actions={view && !view.corsIsDefault ? <ResetButton title={t("remote.resetDefault")} disabled={busy || confirming} onClick={() => void changeCors(null)} /> : undefined}
    >
      {!settings && !error && <Loading rows={1} />}
      {view?.cors.length === 0 && <EmptyState>{t("remote.cors.empty")}</EmptyState>}
      {view && view.cors.length > 0 && <InPlaceList id="remote.cors" items={view.cors} text={(origin) => [origin]} basis={t("remote.cors.order")} none={t("remote.cors.empty")}
        placeholder={t("remote.cors.filter")} summary={t("remote.cors.summary", { n: view.cors.length })} effect={{ agents: "access", source: "host" }} row={(origin) => (
        <SettingsGroup agents="access" source="host" key={origin}><ListRow
          key={origin}
          title={<span className="font-mono text-xs">{origin}</span>}
          detail={view.corsIsDefault ? t("remote.cors.default") : undefined}
          actions={<RemoveButton title={t("remote.remove")} disabled={busy} onRemove={() => {
            // Acts at once; 撤销 writes back the list as it was (null: it was the default; lib/undoToast).
            const before = view.corsIsDefault ? null : view.cors;
            void patch({ managementCorsOrigins: view.cors.filter((o) => o !== origin) }).then((ok) => { if (ok) offerUndo(t("undoToast.removed", { name: origin }), () => patch({ managementCorsOrigins: before })); });
          }} />}
        /></SettingsGroup>
      )} />}
      {view && (
        <div className="flex flex-wrap items-center gap-2 py-2.5">
          <SettingsGroup agents="access" source="host"><TextInput
            mono
            width="w-72"
            label={t("remote.cors.add")}
            value={draft}
            placeholder="https://app.example.com"
            onChange={(v) => (setDraft(v), setProblem(null))}
            onKeyDown={(e) => {
              if (isImeComposing(e)) return;
              if (e.key === "Enter") add();
            }}
          /></SettingsGroup>
          <SettingsGroup agents="access" source="host"><Button disabled={busy || !draft.trim()} onClick={add}>
            {t("remote.cors.add")}
          </Button></SettingsGroup>
          {problem && <span className="text-xs text-danger">{problem}</span>}
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Section>
  );
}

function TokenRow({ token, own, busy, onRevoke, rename }: { token: ClientTokenView; own: boolean; busy: boolean; onRevoke(): void; rename: { can: boolean; editing: boolean; start(): void; cancel(): void; save(name: string | null): Promise<boolean> } }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const device = token.kind === "device";
  const used = unixSeconds(token.lastUsedAt);
  const created = unixSeconds(token.createdAt);
  const parts = [
    device ? (token.platform && PLATFORMS.has(token.platform) ? t(`remote.platform.${token.platform}` as MessageKey) : t("remote.token.device")) : t("remote.token.client"),
    used !== null ? t("remote.token.lastUsed", { when: formatWhen(used, now, locale) }) : t("remote.token.neverUsed"),
    token.lastAddress ? <MaskedAddress address={token.lastAddress} /> : null,
    created !== null ? t("remote.token.created", { when: formatWhen(created, now, locale) }) : null,
  ].filter(Boolean);
  const Icon = device ? Smartphone : KeyRound;
  return (
    <SettingsGroup agents="access" source="host"><ListRow
      leading={<Icon size={15} className={device ? "text-accent" : "text-subtle"} />}
      title={<TokenTitle token={token} editing={rename.editing} onSave={rename.save} onCancel={rename.cancel} extra={own && <Tag tone="accent">{t("remote.token.own")}</Tag>} />}
      detail={parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && " · "}
          {part}
        </Fragment>
      ))}
      actions={
        <>
          {rename.can && !rename.editing && <RenameTokenButton disabled={busy} onClick={rename.start} />}
          <ArmedRemove label={t("users.revoke")} title={own ? t("remote.token.revokeOwn") : t("remote.token.revoke")} armedLabel={t("remote.token.revokeArmed")} disabled={busy} onRemove={onRevoke} />
        </>
      }
    /></SettingsGroup>
  );
}

/**
 * 配对设备 of an older host (no cutex `users`): a one-time v1 code and the host's token list. A host with
 * `users` adds devices in its 设备 list instead (modules/users/AddDevice.tsx), so there this card is empty.
 */
/** 已配对的设备和客户端. Long lists (owner 2026-12-19, docs/ui/long-list.md §0): the card shows five (devices first,
 *  newest first) and 「全部（M）›」; `all`: the sub-page with every token, paged (no pairing form there). */
export function PairingSection({ all = false }: { all?: boolean } = {}) {
  const api = useTargetApi();
  const { t } = useI18n();
  const key = useDaemonKey();
  const targetHost = useTargetHostId();
  const notify = useApp((s) => s.notify);
  const ownTokenId = useApp((s) => s.hosts?.hosts.find((h) => h.id === targetHost)?.tokenId) ?? null;
  const [tokens, setTokens] = useState<ClientTokenView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<PairingCodeView | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [paired, setPaired] = useState<ClientTokenView | null>(null);
  const known = useRef<Set<string>>(new Set());
  const features = useTargetFeatures();
  const withUsers = features.has(USERS_FEATURE);
  // client-token-rename (owner only: a non-owner connection has the capability stripped).
  const canRename = features.has(CLIENT_TOKEN_RENAME_FEATURE);
  const [renaming, setRenaming] = useState<string | null>(null);
  // device-scope: what the paired device may do.
  const withScope = features.has(DEVICE_SCOPE_FEATURE);
  const [scope, setScope] = useState<DeviceScope>("full");
  const scopeCard = useSettingsCard();
  const lock = useOwnerLocalLock(targetHost);
  const hostLabel = useHostScope().host(targetHost)?.view.label ?? targetHost;

  const load = useCallback(async () => {
    try {
      const list = await api.clientTokens();
      setTokens(list);
      return list;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  }, []);
  useEffect(() => {
    setTokens(null);
    setCode(null);
    setPaired(null);
    setError(null);
    setRenaming(null);
    if (key && !withUsers) void load();
  }, [key, withUsers, load]);

  // While a code is live: poll the token list; a new token = the phone paired.
  useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => {
      if (secondsLeft(code.expiresAt, Date.now()) === 0) return;
      void load().then((list) => {
        const fresh = list ? newTokens(list, known.current) : [];
        if (fresh.length === 0) return;
        setPaired(fresh[0]!);
        setCode(null);
        tokensChanged();
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [code, load]);

  if (!key || withUsers) return null;

  const generate = async () => {
    setBusy(true);
    setError(null);
    setPaired(null);
    try {
      const list = (await load()) ?? tokens ?? [];
      known.current = new Set(list.map((x) => x.tokenId));
      setCode(await api.createPairingCode(label.trim() || undefined, undefined, withScope ? scope : undefined));
    } catch (e) {
      const text = errorText(e);
      setError(accessRefusalText(t, accessRefusalOf(e, { action: "pairingCode" }), hostLabel) ?? (text.includes("too_many_pairing_codes") ? t("remote.pair.tooMany") : text));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (token: ClientTokenView) => {
    setBusy(true);
    try {
      await api.revokeClientToken(token.tokenId);
      notify(t("remote.token.revoked", { name: tokenName(token, t) }));
      await load();
      tokensChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const rename = async (token: ClientTokenView, name: string | null) => {
    setError(null);
    try {
      await api.renameClientToken(token.tokenId, name);
      await load();
      return true;
    } catch (e) {
      setError(t("device.renameFailed", { message: errorText(e) }));
      return false;
    }
  };
  const sorted = tokens ? sortTokens(tokens) : null;
  const tokenRow = (token: ClientTokenView) => (
        <TokenRow
          key={token.tokenId}
          token={token}
          own={token.tokenId === ownTokenId}
          busy={busy}
          onRevoke={() => void revoke(token)}
          rename={{ can: canRename, editing: renaming === token.tokenId, start: () => setRenaming(token.tokenId), cancel: () => setRenaming(null), save: (name) => rename(token, name) }}
        />
  );
  if (all) return <PairedAll tokens={sorted} error={error} row={tokenRow} />;
  const shown = sorted?.slice(0, ON_PAGE) ?? [];
  return (
    <Section title={t("remote.pair.title")} hint={t("remote.pair.hint")} actions={<RefreshButton disabled={busy} onClick={() => load()} />}>
      {code ? (
        <PairingCard code={code} busy={busy} onRenew={() => void generate()} onClose={() => setCode(null)} />
      ) : (
        <div className="-mx-4 flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <SettingsGroup agents="access" source="host"><TextInput width="w-48" label={t("remote.pair.label")} value={label} maxLength={60} placeholder={t("remote.pair.labelPlaceholder")} onChange={setLabel} /></SettingsGroup>
          {paired && <span className="text-xs text-ok-text">{t("remote.pair.paired", { name: tokenName(paired, t) })}</span>}
        </div>
      )}
      {!code && withScope && !lock.locked && <PairScope value={scope} ownerDevice onChange={setScope} card={scopeCard.ref} />}
      {!code && !lock.locked && (!withScope || scope === "full") && features.has(OWNER_DEVICE_NOTICE_FEATURE) && <OwnerCodeWarning host={hostLabel} />}
      {!code && (
        <div className="-mx-4 flex flex-wrap items-center justify-end gap-2 border-b border-border px-4 py-2.5">
          {lock.hint && <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-subtle"><Lock size={12} />{lock.hint}</span>}
          <SettingsGroup agents="access" source="host"><Button primary disabled={busy || lock.locked} title={lock.hint ?? undefined} onClick={() => void generate()}>
            {busy ? t("remote.pair.generating") : t("remote.pair.generate")}
          </Button></SettingsGroup>
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="pt-2 text-xs font-medium text-subtle">{t("remote.pair.devices")}</div>
      {sorted === null && !error && <Loading rows={2} />}
      {sorted?.length === 0 && <EmptyState>{t("remote.pair.noDevices")}</EmptyState>}
      {!!sorted?.length && (
        <ListPreview total={sorted.length} shown={shown.length} effect={{ agents: "access", source: "host" }} basis={t("list.basis.devicesNewest")} none={t("remote.pair.noDevices")}
          summary={t("remote.pair.summary", { n: sorted.length })} onAll={() => useApp.getState().openSettings("access", { sub: "paired" })}>
          {shown.map(tokenRow)}
        </ListPreview>
      )}
    </Section>
  );
}

function PairedAll({ tokens, error, row }: { tokens: ClientTokenView[] | null; error: string | null; row(token: ClientTokenView): React.ReactNode }) {
  const { t } = useI18n();
  const list = usePagedList(tokens ?? [], { id: "access.pairedTokens", text: (token) => [tokenName(token, t), token.label, token.deviceName] });
  return (
    <ListSubPage id={settingsAnchorId("remote-access.pairing-all")} query={list.query} onQuery={list.setQuery} placeholder={t("remote.pair.filter")}
      order={t("list.basis.devicesNewest")} view={list.view}
      notice={error ? <span>{error}</span> : undefined}
      empty={tokens === null && !error ? <Loading rows={3} /> : list.matched.length ? undefined : <ListSubPageEmpty filtered={!!list.query.trim()}>{t("remote.pair.noDevices")}</ListSubPageEmpty>}
      pager={<ListPager list={list} />}>
      {list.rows.map(row)}
    </ListSubPage>
  );
}

/** 访问 → 已配对的设备和客户端: every token, paged. */
export function PairedSubPage() {
  useScrollToSettingsAnchor();
  return <PairingSection all />;
}
