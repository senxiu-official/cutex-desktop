// 固定出口 (owner 2026-12-15, account fingerprint isolation): Settings → 浏览器 lists this desktop's named proxy exits
// (add / edit / credentials from the clipboard / delete), and an owner identity's page picks one or 沿用浏览器设置 and
// shows the exit's state. Main owns the exits, the credentials (this page only learns 已保存) and the choice; a preload
// without `egress`, or an identity main does not list, shows nothing here.
import { useEffect, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { ArmedRemove, AddButton, Button, EmptyState, ErrorNote, InfoTip, ListRow, Notice, Section, Select, SettingRow, SettingsGroup, TextInput, TextLink } from "../../components/settings/Form";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { ProxyLinks } from "../../components/settings/ProxyLinks";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useApp } from "../../store";
import type { BrowserEgressExitView, BrowserIdentityEgressSelection } from "../../../../shared/browserEgress";
import { withCode } from "../../lib/unknownCode";
import { EXIT_NAME_MAX, credentialLike, nameProblem, sameEndpoint, egressBridge, egressRequest, endpointProblem, identitiesUsing, isSocksEndpoint, readBrowserEgress, useBrowserEgress, watchBrowserEgress, type EndpointProblem } from "./egress";

type T = ReturnType<typeof useI18n>["t"];
const INHERIT = "__inherit";
const REMOVED = "__removed";
const DAMAGED = "__damaged";

// Main's codes with words; any other code shows after generic words (「操作失败（code）」, feedback-show-unknown-codes).
const ERRORS: Record<string, MessageKey> = {
  invalid_request: "browser.egress.error.invalid_request", exit_not_found: "browser.egress.error.exit_not_found",
  identity_not_found: "browser.egress.error.identity_not_found", invalid_endpoint: "browser.egress.error.invalid_endpoint",
  invalid_credentials: "browser.egress.error.invalid_credentials", credentials_unavailable: "browser.egress.error.credentials_unavailable",
  egress_storage_failed: "browser.egress.error.egress_storage_failed", unsupported_operation: "browser.egress.error.unsupported_operation",
  credentials_in_field: "browser.egress.error.credentials_in_field",
};
const STATUSES: Record<string, MessageKey> = {
  inherit: "browser.egress.status.inherit", idle: "browser.egress.status.idle", switching: "browser.egress.status.switching",
  ready: "browser.egress.status.ready", paused: "browser.egress.status.paused",
};
const REASONS: Record<string, MessageKey> = {
  exit_missing: "browser.egress.reason.exit_missing", credentials_unavailable: "browser.egress.reason.credentials_unavailable",
  upstream_unavailable: "browser.egress.reason.upstream_unavailable", external_disabled: "browser.egress.reason.external_disabled",
  storage_damaged: "browser.egress.reason.storage_damaged",
};
const DNS: Record<string, MessageKey> = { desktop: "browser.egress.dns.desktop", proxy: "browser.egress.dns.proxy", unknown: "browser.egress.dns.unknown" };
const PROBLEMS: Record<EndpointProblem, MessageKey> = {
  empty: "browser.egress.form.problem.empty", credentials: "browser.egress.form.problem.credentials",
  scheme: "browser.egress.form.problem.scheme", format: "browser.egress.form.problem.format",
};
const words = (t: T, table: Record<string, MessageKey>, code: string, other: MessageKey): string =>
  Object.hasOwn(table, code) ? t(table[code]!) : withCode(t, t(other), code);
const errorText = (t: T, code: string) => words(t, ERRORS, code, "browser.egress.error.other");

function EgressError({ target }: { target: string }) {
  const { t } = useI18n();
  const error = useBrowserEgress((s) => (s.error?.target === target ? s.error.code : null));
  return error ? <ErrorNote><span data-egress-error={error}>{errorText(t, error)}</span></ErrorNote> : null;
}

/** Settings → 浏览器 → 固定出口 (this desktop's list). Nothing on a preload without `egress` (search and 快捷导航 say so,
 *  lib/settingsCardsShown); a failed read says so here, with 重试. */
export function BrowserEgressExitsSection() {
  const { t } = useI18n();
  useEffect(() => watchBrowserEgress(), []);
  const supported = useBrowserEgress((s) => s.supported);
  const state = useBrowserEgress((s) => s.state);
  const failed = useBrowserEgress((s) => s.failed);
  const [editingId, setEditing] = useState<string | null>(null);
  if (failed !== null && !state) return (
    <Section id={settingsAnchorId("browser-egress")} title={t("browser.egress.exits.title")} hint={t("browser.egress.exits.hint")}>
      <ErrorNote onRetry={() => void readBrowserEgress()}><span data-egress-read-failed={failed}>{withCode(t, t("browser.egress.exits.readFailed"), failed)}</span></ErrorNote>
    </Section>
  );
  if (!supported || !state) return null;
  // An exit removed while its form was open (another window, main's reset) leaves no stale form behind.
  const editing = editingId === "new" || state.exits.some((x) => x.id === editingId) ? editingId : null;
  // A damaged table takes no new exits until it is reset (main would answer egress_storage_failed).
  return (
    <Section id={settingsAnchorId("browser-egress")} title={t("browser.egress.exits.title")} hint={t("browser.egress.exits.hint")} info={t("browser.egress.exits.info")}
      actions={editing === null && !state.storageDamaged ? <AddButton onClick={() => setEditing("new")}>{t("browser.egress.exits.add")}</AddButton> : undefined}>
      <SettingsGroup agents="now" source="local"><div data-egress-exits="">
        <ProxyLinks from="browser" />
        {state.storageDamaged && <StorageDamaged />}
        {editing === "new" && <ExitForm onDone={() => setEditing(null)} />}
        {!state.exits.length && editing !== "new" && !state.storageDamaged && <EmptyState>{t("browser.egress.exits.empty")}</EmptyState>}
        {state.exits.map((exit) => editing === exit.id
          ? <ExitForm key={exit.id} exit={exit} onDone={() => setEditing(null)} />
          : <ExitRow key={exit.id} exit={exit} used={identitiesUsing(state, exit.id).length} onEdit={() => setEditing(exit.id)} />)}
        <EgressError target="list" />
      </div></SettingsGroup>
    </Section>
  );
}

/** The exit table could not be read: why, and main's reset (main asks the owner natively; nothing here asks again). */
function StorageDamaged() {
  const { t } = useI18n();
  const canReset = !!egressBridge()?.resetStorage;
  return (
    <div data-egress-storage-damaged="" className="-mx-4 border-b border-border px-4 py-2">
      <Notice>{t("browser.egress.storage.damaged")}</Notice>
      {canReset && <div className="flex justify-end pb-1"><Button title={t("browser.egress.storage.resetTitle")} onClick={() => void egressRequest("list", (e) => e.resetStorage!())}>{t("browser.egress.storage.reset")}</Button></div>}
    </div>
  );
}

function ExitRow({ exit, used, onEdit }: { exit: BrowserEgressExitView; used: number; onEdit(): void }) {
  const { t } = useI18n();
  const socks = isSocksEndpoint(exit.endpoint);
  const target = `exit:${exit.id}`;
  const credentials = socks ? t("browser.egress.exit.credentialsSocks") : exit.hasCredentials ? t("browser.egress.exit.credentialsSaved") : t("browser.egress.exit.credentialsNone");
  return (
    <ListRow
      title={exit.name}
      detail={<span data-egress-exit={exit.id}><span className="font-mono">{exit.endpoint}</span>{" · "}<span data-egress-credentials={socks ? "socks" : exit.hasCredentials ? "saved" : "none"}>{credentials}</span>{" · "}{used ? t("browser.egress.exit.used", { n: used }) : t("browser.egress.exit.unused")}</span>}
      actions={<>
        <Button onClick={onEdit}>{t("browser.egress.exit.edit")}</Button>
        <ReasonButton className={btn()} data-egress-import={exit.id} reason={socks ? t("browser.egress.exit.importSocks") : null} title={t("browser.egress.exit.importTitle")}
          onClick={() => void egressRequest(target, (e) => e.importCredentials(exit.id))}>{t("browser.egress.exit.import")}</ReasonButton>
        {exit.hasCredentials && <ArmedRemove title={t("browser.egress.exit.clear")} label={t("browser.egress.exit.clear")} armedLabel={t("browser.egress.exit.clearArmed")}
          onRemove={() => void egressRequest(target, (e) => e.clearCredentials(exit.id))} />}
        <ArmedRemove title={used ? `${t("browser.egress.exit.remove")}: ${t("browser.egress.exit.removeUsed", { n: used })}` : t("browser.egress.exit.remove")} armedLabel={t("browser.egress.exit.removeArmed")}
          onRemove={() => void egressRequest(target, (e) => e.removeExit(exit.id))} />
      </>}
      below={<>
        {!socks && exit.hasCredentials && <p data-egress-basic={exit.id} className="flex items-center gap-1 pb-1 text-xs text-subtle">{t("browser.egress.exit.basic")}<InfoTip>{t("browser.egress.exit.basicInfo")}</InfoTip></p>}
        <EgressError target={target} />
      </>}
    />
  );
}

function ExitForm({ exit, onDone }: { exit?: BrowserEgressExitView; onDone(): void }) {
  const { t } = useI18n();
  const [name, setName] = useState(exit?.name ?? "");
  const [endpoint, setEndpoint] = useState(exit?.endpoint ?? "");
  const [busy, setBusy] = useState(false);
  // A proxy address with credentials typed or pasted into either field is dropped at once (never kept in state or sent).
  const [dropped, setDropped] = useState(false);
  // An address change on an exit with saved credentials clears them for good: the first press asks, the second saves.
  const [confirming, setConfirming] = useState(false);
  const target = exit ? `exit:${exit.id}` : "new";
  // The notice stays until the form closes: the owner sees why a field emptied.
  const guard = (set: (v: string) => void) => (value: string) => {
    if (credentialLike(value)) { set(""); setDropped(true); } else set(value);
    setConfirming(false);
  };
  const problem = endpointProblem(endpoint);
  const badName = nameProblem(name);
  // Only once something is typed: an empty new form says nothing yet (the Save button's hover still does).
  const shownProblem = endpoint.trim() ? problem : null;
  const reason = badName === "empty" ? t("browser.egress.form.nameMissing") : badName === "long" ? t("browser.egress.form.nameLong", { n: EXIT_NAME_MAX })
    : problem ? t(PROBLEMS[problem]) : null;
  const clearsCredentials = !!exit?.hasCredentials && !problem && !sameEndpoint(endpoint, exit.endpoint);
  async function save() {
    setBusy(true);
    const ok = await egressRequest(target, (e) => e.saveExit({ ...(exit ? { id: exit.id } : {}), name: name.trim(), endpoint: endpoint.trim() }));
    setBusy(false);
    setConfirming(false);
    if (ok) onDone();
  }
  // Enter and the button take the same path (and the same one confirmation). A held Enter's auto-repeat is ignored, so
  // the confirmation always takes a new press or click (review 07cf71f9 round 2).
  function submit() {
    if (reason || busy) return;
    if (clearsCredentials && !confirming) { setConfirming(true); return; }
    void save();
  }
  return (
    <div data-egress-form={exit?.id ?? "new"} className="-mx-4 border-b border-border px-4 py-2 last:border-b-0">
      <div className="pb-1 text-sm font-medium">{exit ? t("browser.egress.form.editTitle") : t("browser.egress.form.newTitle")}</div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-1 text-sm">
        <span className="text-muted">{t("browser.egress.form.name")}</span>
        <TextInput value={name} onChange={guard(setName)} placeholder={t("browser.egress.form.namePlaceholder")} label={t("browser.egress.form.name")} width="w-full max-w-64" autoFocus
          onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) submit(); }} />
        <span className="text-muted">{t("browser.egress.form.endpoint")}</span>
        <TextInput value={endpoint} onChange={guard(setEndpoint)} placeholder={t("browser.egress.form.endpointPlaceholder")} label={t("browser.egress.form.endpoint")} mono width="w-full max-w-96"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) submit(); }} />
      </div>
      {dropped && <p data-egress-dropped="" role="status" className="py-1 text-xs text-warn">{t("browser.egress.form.dropped")}</p>}
      {badName === "long" && <p data-egress-problem="nameLong" className="py-1 text-xs text-danger">{t("browser.egress.form.nameLong", { n: EXIT_NAME_MAX })}</p>}
      {shownProblem && <p data-egress-problem={shownProblem} className="py-1 text-xs text-danger">{t(PROBLEMS[shownProblem])}</p>}
      {clearsCredentials && <p data-egress-endpoint-change="" className={`py-1 text-xs ${confirming ? "text-danger" : "text-subtle"}`}>{t(confirming ? "browser.egress.form.endpointChangeConfirm" : "browser.egress.form.endpointChange")}</p>}
      <div className="flex justify-end gap-1.5 pt-1">
        <Button onClick={onDone}>{t("browser.egress.form.cancel")}</Button>
        <ReasonButton className={btn({ variant: confirming ? "secondary" : "primary", danger: confirming })} data-egress-save={confirming ? "confirm" : ""} reason={reason} disabled={busy}
          onClick={submit}>{t(confirming ? "browser.egress.form.saveClearArmed" : clearsCredentials ? "browser.egress.form.saveClear" : "browser.egress.form.save")}</ReasonButton>
      </div>
      <EgressError target={target} />
    </div>
  );
}

const statusText = (t: T, selection: BrowserIdentityEgressSelection) => words(t, STATUSES, selection.status, "browser.egress.status.other");
const reasonText = (t: T, reason: string) => words(t, REASONS, reason, "browser.egress.reason.other");

const DOT: Record<string, string> = { ready: "bg-ok", switching: "bg-warn", paused: "bg-danger", idle: "bg-subtle", inherit: "bg-subtle" };

/** An owner identity's 网络出口 (its page in Settings → 浏览器). Nothing unless main lists the identity. */
export function IdentityEgressSection({ identityId }: { identityId: string }) {
  const { t } = useI18n();
  useEffect(() => watchBrowserEgress(), []);
  const supported = useBrowserEgress((s) => s.supported);
  const state = useBrowserEgress((s) => s.state);
  const selection = state?.identities[identityId];
  if (!supported || !state || !selection) return null;
  const target = `identity:${identityId}`;
  const reason = selection.reason as string | undefined;
  const paused = selection.status === "paused";
  const listed = selection.exitId !== null && state.exits.some((x) => x.id === selection.exitId);
  // A damaged binding, or a binding into a damaged table, is not 沿用 nor 已移除: its own placeholder, so choosing
  // 沿用浏览器设置 (or an exit) is a real change that main applies at once.
  const damaged = reason === "storage_damaged" || (!!state.storageDamaged && selection.exitId !== null && !listed);
  const removed = !damaged && selection.exitId !== null && !listed;
  const value = damaged ? DAMAGED : selection.exitId === null ? INHERIT : removed ? REMOVED : selection.exitId;
  const options = [
    { value: INHERIT, label: t("browser.egress.identity.inherit") },
    ...state.exits.map((x) => ({ value: x.id, label: x.name })),
    ...(removed ? [{ value: REMOVED, label: t("browser.egress.identity.removed"), disabled: true }] : []),
    ...(damaged ? [{ value: DAMAGED, label: t("browser.egress.identity.damaged"), disabled: true }] : []),
  ];
  // A damaged binding has 恢复沿用浏览器设置 instead of 重试 (contract v4).
  const retryBlocked = reason === "exit_missing" || removed ? t("browser.egress.identity.retryRemoved")
    : reason === "external_disabled" ? t("browser.egress.identity.retryExternal") : null;
  return (
    <Section id={settingsAnchorId("browser-identity-egress")} title={t("browser.egress.identity.title")} hint={t("browser.egress.identity.hint")} info={t("browser.egress.identity.info")}>
      <SettingsGroup agents="now" source="local"><div data-identity-egress={identityId}>
        <SettingRow agents="now" source="local" label={t("browser.egress.identity.label")}>
          <Select value={value} options={options} label={t("browser.egress.identity.label")}
            onChange={(next) => { if (next !== REMOVED && next !== DAMAGED) void egressRequest(target, (e) => e.setExit(identityId, next === INHERIT ? null : next)); }} />
        </SettingRow>
        <div data-egress-status={selection.status} data-egress-reason={reason} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-xs">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[selection.status] ?? "bg-subtle"}`} />
          <span className={paused ? "text-danger" : "text-muted"}>{statusText(t, selection)}</span>
          {reason && <span className="text-subtle">{reasonText(t, reason)}</span>}
          {damaged && <button type="button" className={btn({ size: "sm" })} data-egress-inherit={identityId}
            onClick={() => void egressRequest(target, (e) => e.setExit(identityId, null))}>{t("browser.egress.identity.restoreInherit")}</button>}
          {paused && !damaged && <ReasonButton className={btn({ size: "sm" })} data-egress-retry={identityId}
            reason={retryBlocked} onBlocked={reason === "external_disabled" ? () => useApp.getState().openSettings("browser") : undefined}
            onClick={() => void egressRequest(target, (e) => e.retry(identityId))}>{t("browser.egress.identity.retry")}</ReasonButton>}
        </div>
        {selection.exitId !== null && selection.publicDns !== undefined && <div data-egress-dns={selection.publicDns} className="flex items-center gap-1 pb-2 text-xs">
          <span className="text-subtle">{t("browser.egress.dns.label")}</span>
          <span className="text-muted">{words(t, DNS, selection.publicDns, "browser.egress.dns.other")}</span>
          <InfoTip>{t("browser.egress.dns.info")}</InfoTip>
        </div>}
        {state.storageDamaged && <p data-egress-storage-damaged="" className="pb-2 text-xs text-warn">{t("browser.egress.identity.storageDamaged")}{" "}
          <TextLink onClick={() => useApp.getState().openSettings("browser", { anchor: "browser-egress" })}>{t("browser.egress.identity.manage")}</TextLink></p>}
        {!state.exits.length && !state.storageDamaged && <p className="pb-2 text-xs text-subtle">{t("browser.egress.identity.noExits")}{" "}
          <TextLink onClick={() => useApp.getState().openSettings("browser", { anchor: "browser-egress" })}>{t("browser.egress.identity.manage")}</TextLink></p>}
        <EgressError target={target} />
      </div></SettingsGroup>
    </Section>
  );
}
