// How a new phone is enrolled (owner 2026-12-09, r327): over USB or USB+SSH by default, its data then goes through
// the relay. The host's Tailscale addresses go into the QR only when the owner ticks 「也加入 Tailscale 地址」 (other
// users may still pair over Tailscale). Hosts without `pairing-include-tailnet-v1` show neither the hint nor the box
// and keep their old QR contents.
import { PAIRING_INCLUDE_TAILNET_FEATURE } from "@cutex-desktop/cutex-client";
import { Button, InfoTip, SettingsGroup, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useTargetFeatures } from "../../lib/targetHost";
import { useApp } from "../../store";
import { RELAY_PAIRING_ANCHOR, useHostRelayPairing } from "./RelayPairing";

export function PairingRouteChoice({ includeTailnet, onChange, disabled }: { includeTailnet: boolean; onChange(next: boolean): void; disabled?: boolean }) {
  const { t } = useI18n();
  if (!useTargetFeatures().has(PAIRING_INCLUDE_TAILNET_FEATURE)) return null;
  return (
    <div className="space-y-1 py-1.5 text-xs" data-testid="pair-route-choice">
      <p className="text-subtle">{t("users.pair.usbHint")}</p>
      <SettingsGroup agents="access" source="host"><label className="flex w-fit items-center gap-1.5 text-muted">
        <Toggle size="sm" checked={includeTailnet} disabled={disabled} label={t("users.pair.includeTailnet")} onChange={onChange} data-testid="pair-include-tailnet" />
        {t("users.pair.includeTailnet")}
        <InfoTip>{t("users.pair.includeTailnetInfo")}</InfoTip>
      </label></SettingsGroup>
    </div>
  );
}

/** The 设备 card's 公网扫码配对 row (its state says whether the host has the entry at all). */
const showRelayRow = () => useApp.getState().openSettings("access", { sub: "devices", anchor: RELAY_PAIRING_ANCHOR });

/**
 * The QR would carry no address the phone can use (r49 review of r327): a v2 invite refused with
 * `no_pairing_route`, or a v1 code that came back with no address at all. Say so plainly instead of showing a QR
 * that cannot work, and offer the two ways out: put the Tailscale addresses in and retry, or the relay's entry.
 */
export function NoPairingRoute({ host, includeTailnet, busy, onRetryTailnet, relayState, relayButton = true }: {
  host: string;
  includeTailnet: boolean;
  busy: boolean;
  /** Without it (a QR already shown by another entry): no Tailscale retry button. */
  onRetryTailnet?(): void;
  /** A live QR whose only route is the relay entry: switched off, or on but not listening (InviteCard). */
  relayState?: "off" | "down";
  /** False when the 公网扫码配对 offer above already has the button. */
  relayButton?: boolean;
}) {
  const { t } = useI18n();
  // A host without `includeTailnet` (older cutex) never left Tailscale addresses out: it simply has none.
  const tailnetOpt = useTargetFeatures().has(PAIRING_INCLUDE_TAILNET_FEATURE);
  const canTailnet = tailnetOpt && !includeTailnet && !!onRetryTailnet;
  const relay = useHostRelayPairing();
  const status = relay && !relay.locked ? relay.state.status : null;
  // Configured but off: one click turns the entry on. Not configured: setting it up happens on the host itself.
  const switchOn = !!status?.configured && !status.enabled;
  const notConfigured = !!status && !status.configured;
  return (
    <div className="my-2 rounded-md border border-warn/30 bg-warn/5 px-3 py-2" data-testid="pair-no-route">
      <p className="text-xs text-warn">{relayState === "off" ? t("users.pair.noRoute.relayOff", { host }) : relayState === "down" ? t("users.pair.noRoute.relayDown", { host }) : t(canTailnet ? "users.pair.noRoute" : "users.pair.noRouteTailnet", { host })}</p>
      {relayState && <p className="mt-1 text-xs text-subtle">{t(canTailnet ? "users.pair.noRoute.options" : "users.pair.noRoute.optionsNoTailnet", { host })}</p>}
      {notConfigured && <p className="mt-1 text-xs text-subtle" data-testid="pair-no-route-relay-setup">{t("users.pair.noRoute.relaySetup", { host })}</p>}
      <div className="mt-1.5 flex flex-wrap gap-2">
        {canTailnet && (
          <SettingsGroup agents="access" source="host">
            <Button primary disabled={busy} onClick={onRetryTailnet}>{t("users.pair.noRoute.retryTailnet")}</Button>
          </SettingsGroup>
        )}
        {relayButton && relay && !relay.locked && (
          <SettingsGroup agents="access" source="host">
            <Button disabled={busy || relay.state.busy} onClick={() => (switchOn ? void relay.state.set(true) : showRelayRow())}>{t("users.pair.noRoute.openRelay")}</Button>
          </SettingsGroup>
        )}
      </div>
    </div>
  );
}
