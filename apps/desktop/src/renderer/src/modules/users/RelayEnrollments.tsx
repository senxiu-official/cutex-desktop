// 中继开通 on a host's 设备 card (owner 2026-12-02, report af-6ee8e963 §1–2). 待批的中继开通: each phone that asked
// for a relay certificate (rev 8 enrollment), with its 6-digit check code, both fingerprints in groups of four and
// the time left; 批准 goes through main (native dialog with the code and full fingerprints, a second read of the
// host's list, then the exact CSR). 中继证书: issued certificates with 吊销 (native confirm in main; a failure says
// so). 补开中继: an existing-device QR invite (contract rev 9) for a paired phone that lost or never had relay
// access. Hosts without the routes (older cutex) or connections that may not (not owner-local full) show nothing.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { RadioTower } from "lucide-react";
import type { CreatedPairingInviteView, RelayApproveResult, RelayCertificateView, RelayEnrollmentView } from "../../../../shared/ipc";
import { accessRefusalOf, type UserTokenRecord, type UsersRefusal } from "../../../../shared/users";
import { Button, ErrorNote, SettingsGroup } from "../../components/settings/Form";
import { accessRefusalText, useOwnerLocalLock } from "../../components/settings/OwnerDevices";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { groupedHex, spacedCode, usePairingInvites } from "../../lib/pairingInvites";
import { formatCountdown, secondsLeft } from "../../lib/remoteAccess";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useNow } from "../../lib/time";
import { useHostScope } from "../../lib/useHostScope";
import { refusalText } from "../../lib/userGrants";
import { InviteCard, useAddDeviceSupport } from "./AddDevice";
import { NoPairingRoute, PairingRouteChoice } from "./PairingRoute";
import { RELAY_ENROLL_ANCHOR, RELAY_ENROLLMENT_ADMIN_FEATURE, relayCheckCode, useRelayEnrollments } from "./relayEnrollStore";

type T = ReturnType<typeof useI18n>["t"];

const errorText = (t: T, error: UsersRefusal, host: string) =>
  accessRefusalText(t, accessRefusalOf({ ok: false, error }, { action: "pairingCode" }), host) ?? refusalText(error, (key, vars) => t(key as never, vars));

/** A token's shown name (the owner's name for it, the phone's, its label). */
const tokenName = (token: UserTokenRecord | undefined) => token?.ownerName || token?.deviceName || token?.label || null;

/** 待批的中继开通 + 中继证书 (the 设备 card's part); null when this host / connection has none. */
export function RelayEnrollmentPart({ tokens }: { tokens: readonly UserTokenRecord[] }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const known = useTargetFeatures().has(RELAY_ENROLLMENT_ADMIN_FEATURE);
  const lock = useOwnerLocalLock(hostId);
  const state = useRelayEnrollments(hostId, !lock.locked, known);
  const host = useHostScope().host(hostId)?.view.label ?? hostId;
  if (lock.locked || state.supported === false || (state.supported === null && !known)) return null;
  const certs = state.certificates ?? [];
  const live = certs.filter((c) => !c.revoked && c.active);
  const done = certs.length - live.length;
  return (
    <div id={settingsAnchorId(RELAY_ENROLL_ANCHOR)} className="-mx-4 border-t border-border px-4 py-2.5" data-testid="relay-enroll">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <RadioTower size={14} className="text-subtle" />
        {t("users.relayEnroll.title")}
        {state.enrollments.length > 0 && <Tag tone="attention">{state.enrollments.length}</Tag>}
      </div>
      <p className="text-xs text-subtle">{t("users.relayEnroll.hint")}</p>
      {state.error && state.error.code !== "unreachable" && <ErrorNote>{errorText(t, state.error, host)}</ErrorNote>}
      {state.enrollments.length === 0 ? (
        <p className="py-1.5 text-xs text-subtle" data-testid="relay-enroll-none">{t("users.relayEnroll.none")}</p>
      ) : (
        state.enrollments.map((row) => <EnrollmentRow key={row.enrollmentId} row={row} host={host} approve={state.approve} />)
      )}
      <div className="mt-3 text-sm font-medium">{t("users.relayEnroll.certs")}</div>
      {state.certError && state.certError.code !== "unreachable" && <ErrorNote>{errorText(t, state.certError, host)}</ErrorNote>}
      {state.certificates && live.length === 0 && <p className="py-1.5 text-xs text-subtle">{t("users.relayEnroll.certsNone")}</p>}
      {live.length > 0 && (
        <div className="mt-1 divide-y divide-border/60" data-testid="relay-certs">
          {live.map((cert) => <CertificateRow key={cert.certificateId} cert={cert} name={tokenName(tokens.find((tk) => tk.tokenId === cert.deviceId))} host={host} revoke={state.revoke} />)}
        </div>
      )}
      {done > 0 && <p className="mt-1 text-xs text-subtle">{t("users.relayEnroll.certsEnded", { n: done })}</p>}
    </div>
  );
}

function EnrollmentRow({ row, host, approve }: { row: RelayEnrollmentView; host: string; approve(row: RelayEnrollmentView, texts: Parameters<ReturnType<typeof useRelayEnrollments>["approve"]>[1]): Promise<RelayApproveResult> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const now = useNow(true);
  const left = secondsLeft(row.expiresAt, now);
  const device = row.deviceName || row.deviceLabel || row.deviceId;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await approve(row, {
        title: t("users.relayEnroll.dialog.title", { host }),
        message: t("users.relayEnroll.dialog.message", { device: "{device}", host: "{host}" }),
        detail: t("users.relayEnroll.dialog.detail", { code: "{code}", csr: "{csr}", key: "{key}" }),
        allow: t("users.relayEnroll.dialog.allow"),
        cancel: t("dialog.cancel"),
      });
      if (!r.ok && "changed" in r) setError(t("users.relayEnroll.changed"));
      else if (!r.ok && "error" in r) setError(errorText(t, r.error, host));
    } catch (e) {
      setError(t("users.error.other", { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 rounded-lg border border-border bg-surface px-3 py-2.5" data-testid="relay-enroll-row">
      <div className="flex flex-wrap items-start gap-3">
        <Icon name="phone" size="lg" className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{device}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-subtle">
            {row.userName && <span>{t("users.pair.forUser", { user: row.userName })}</span>}
            {row.deviceScope && <Tag tone={row.deviceScope === "full" ? "attention" : undefined}>{t(`ownerDev.scope.${row.deviceScope}` as never)}</Tag>}
            <span className={`tabular-nums ${left < 60 ? "text-warn" : ""}`}>{left > 0 ? t("users.relayEnroll.left", { time: formatCountdown(left) }) : t("users.relayEnroll.expired")}</span>
          </div>
        </div>
        <SettingsGroup agents="access" source="host"><Button primary disabled={busy || left === 0} onClick={() => void run()}>{t("users.relayEnroll.approve")}</Button></SettingsGroup>
      </div>
      <div className="mt-2 ml-[30px] flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xs text-subtle">{t("users.relayEnroll.code")}</span>
        <span className="font-mono text-2xl font-semibold tracking-[0.15em] tabular-nums" data-testid="relay-enroll-code">{spacedCode(relayCheckCode(row.csrSha256))}</span>
      </div>
      <dl className="mt-1 ml-[30px] grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs" data-testid="relay-enroll-prints">
        <dt className="text-subtle">{t("users.pair.csrPrint")}</dt>
        <dd className="font-mono break-all">{groupedHex(details ? row.csrSha256 : row.csrSha256.slice(0, 16))}{details ? "" : " …"}</dd>
        <dt className="text-subtle">{t("users.pair.keyPrint")}</dt>
        <dd className="font-mono break-all">{groupedHex(details ? row.keySha256 : row.keySha256.slice(0, 16))}{details ? "" : " …"}</dd>
      </dl>
      <button className="mt-1 ml-[30px] flex items-center gap-0.5 rounded text-xs text-subtle hover:text-foreground" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
        <Icon name="collapsed" size="xs" className={details ? "rotate-90 transition-transform" : "transition-transform"} />
        {t(details ? "users.relayEnroll.less" : "users.relayEnroll.full")}
      </button>
      <p className="mt-1 ml-[30px] text-xs text-subtle">{t("users.relayEnroll.codeHint")}</p>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

function CertificateRow({ cert, name, host, revoke }: { cert: RelayCertificateView; name: string | null; host: string; revoke: ReturnType<typeof useRelayEnrollments>["revoke"] }) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const expires = Date.parse(cert.expiresAt);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await revoke(cert.certificateId, {
        title: t("users.relayEnroll.revokeDialog.title", { host }),
        message: t("users.relayEnroll.revokeDialog.message", { device: "{device}" }),
        detail: t("users.relayEnroll.revokeDialog.detail", { id: "{id}" }),
        allow: t("users.relayEnroll.revoke"),
        cancel: t("dialog.cancel"),
      });
      if (!r.ok && "changed" in r) setError(t("users.relayEnroll.revokeChanged"));
      else if (!r.ok && "error" in r) setError(t("users.relayEnroll.revokeFailed", { message: errorText(t, r.error, host) }));
    } catch (e) {
      setError(t("users.relayEnroll.revokeFailed", { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="py-1.5" data-testid="relay-cert">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{name ?? cert.deviceId}</div>
          <div className="text-xs text-subtle">
            <span className="font-mono">{groupedHex(cert.certificateId.slice(0, 16))}</span>
            {Number.isFinite(expires) && <span> · {t("users.relayEnroll.expires", { date: new Date(expires).toLocaleDateString(locale) })}</span>}
          </div>
        </div>
        <SettingsGroup agents="access" source="host"><Button disabled={busy} onClick={() => void run()}>{t("users.relayEnroll.revoke")}</Button></SettingsGroup>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

/** 补开中继 on a paired phone's row: whether this host can make an existing-device invite here. */
export function useRelayAddSupport(): boolean {
  const hostId = useTargetHostId();
  const lock = useOwnerLocalLock(hostId);
  return useAddDeviceSupport() === "v2" && !lock.locked;
}

/** The existing-device QR for one paired phone (the phone scans it in its 开通中继; no new device). */
export function RelayAddPanel({ token, onClose }: { token: UserTokenRecord; onClose(): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const host = useHostScope().host(hostId)?.view.label ?? hostId;
  const invites = usePairingInvites(hostId, true, true);
  const [created, setCreated] = useState<CreatedPairingInviteView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** r327: also put the host's Tailscale addresses in this QR (default off). */
  const [includeTailnet, setIncludeTailnet] = useState(false);
  /** 409 `no_pairing_route` for the choice last tried (r49 review): say why, offer Tailscale / the relay. */
  const [noRoute, setNoRoute] = useState<{ tailnet: boolean } | null>(null);
  const create = async (tailnet = includeTailnet) => {
    setBusy(true);
    setError(null);
    setNoRoute(null);
    try {
      const r = await api.createPairingInvite({ deviceId: token.tokenId, ...(tailnet ? { includeTailnet: true } : {}) });
      if (r.ok) {
        setCreated(r.value);
        void invites.reload();
      } else if (r.error.code === "no_pairing_route") setNoRoute({ tailnet });
      else setError(errorText(t, r.error, host));
    } catch (e) {
      setError(t("users.error.other", { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 ml-7 rounded-lg border border-border px-3 py-2.5" data-testid="relay-add">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-medium">{t("users.relayEnroll.add.title", { device: tokenName(token) ?? token.tokenId })}</span>
        <SettingsGroup agents="access" source="host"><Button onClick={onClose}>{t("users.relayEnroll.add.close")}</Button></SettingsGroup>
      </div>
      <p className="mb-2 text-xs text-subtle">{t("users.relayEnroll.add.hint")}</p>
      {created ? (
        // No relay pairing entry on this host: the QR still works over USB / SSH or the same Wi-Fi (InviteCard says which).
        <InviteCard created={created} tailnet={includeTailnet} listed={invites.invites?.find((i) => i.inviteId === created.invite.inviteId)} host={host} busy={busy} onRenew={() => void create()} onAgain={onClose} onRetryTailnet={() => (setIncludeTailnet(true), void create(true))} />
      ) : (
        <>
          <PairingRouteChoice includeTailnet={includeTailnet} onChange={setIncludeTailnet} disabled={busy} />
          <SettingsGroup agents="access" source="host"><Button primary disabled={busy} onClick={() => void create()}>{t("users.relayEnroll.add.create")}</Button></SettingsGroup>
        </>
      )}
      {noRoute && <NoPairingRoute host={host} includeTailnet={noRoute.tailnet} busy={busy} onRetryTailnet={() => (setIncludeTailnet(true), void create(true))} />}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
