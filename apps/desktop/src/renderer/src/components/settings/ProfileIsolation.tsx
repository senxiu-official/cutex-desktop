// Profile 隔离范围 (owner 2026-12-15, account fingerprint isolation), read-only. main/profileIsolation derives the view from
// the account's runtime variants and credential source. One row per runtime variant (matched by id): each fact with its
// meaning behind an ⓘ and the version it needs (owner 2026-12-29: 「未知」 said nothing; shared/profileIsolation
// ISOLATION_SINCE). A fact without evidence says 未确认, never a guess; codes this desktop does not know stay as codes.
import type { ProfileDetail } from "../../../../shared/ipc";
import { ISOLATION_SINCE, type IsolationFact, type ProfileFingerprint, type ProfileIsolationView } from "../../../../shared/profileIsolation";
import type { AgentRuntime } from "../../lib/agentFeatures";
import { useI18n, type MessageKey } from "../../i18n";
import { runtimeName } from "../../lib/runtimeMark";
import { withCode } from "../../lib/unknownCode";
import { IdCopy } from "../IdCopy";
import { useSlot } from "../../modules/react";
import { useApp } from "../../store";
import { FormFields, InfoTip, Section, SettingRow, SettingsGroup, TextLink } from "./Form";

type Variant = ProfileIsolationView["variants"][number];
type Fact = IsolationFact;
const FACTS: readonly Fact[] = ["credential", "device", "runtimeEgress"];
const FACT_LABEL: Record<Fact, MessageKey> = { credential: "proxy.isolation.credential", device: "proxy.isolation.device", runtimeEgress: "proxy.isolation.runtimeEgress" };
/** Each known value's words and its meaning (the ⓘ). */
const VALUES: Record<Fact, Record<string, readonly [MessageKey, MessageKey]>> = {
  credential: {
    profile: ["proxy.isolation.credential.profile", "proxy.isolation.credential.profileInfo"],
    account: ["proxy.isolation.credential.account", "proxy.isolation.credential.accountInfo"],
    host: ["proxy.isolation.credential.host", "proxy.isolation.credential.hostInfo"],
    environment: ["proxy.isolation.credential.environment", "proxy.isolation.credential.environmentInfo"],
    none: ["proxy.isolation.credential.none", "proxy.isolation.credential.noneInfo"],
  },
  device: {
    account: ["proxy.isolation.device.account", "proxy.isolation.device.accountInfo"],
    agent: ["proxy.isolation.device.agent", "proxy.isolation.device.agentInfo"],
    nativeHome: ["proxy.isolation.device.nativeHome", "proxy.isolation.device.nativeHomeInfo"],
  },
  runtimeEgress: {
    profile: ["proxy.isolation.runtimeEgress.profile", "proxy.isolation.runtimeEgress.profileInfo"],
    host: ["proxy.isolation.runtimeEgress.host", "proxy.isolation.runtimeEgress.hostInfo"],
  },
};

export function ProfileIsolation({ detail }: { detail: ProfileDetail }) {
  const { t, locale } = useI18n();
  const view = detail.isolation;
  if (!view) return null;
  const variants = detail.runtimeVariants ?? [];
  const hasFingerprint = variants.some(v => v.runtime === "codex" && v.fingerprint);
  const row = (v: Variant) => {
    const known = variants.find((x) => x.id === v.id);
    if (!known) return <VariantRow key={v.id} variant={v} label={v.id} />;
    const name = runtimeName(known.runtime as AgentRuntime, locale) ?? known.runtime;
    const label = known.id === known.runtime ? name : `${name} · ${known.id}`;
    if (known.runtime === "codex" && known.fingerprint)
      return <FingerprintRow key={v.id} variant={v} fingerprint={known.fingerprint} label={label} />;
    return <VariantRow key={v.id} variant={v} label={label} runtime={known.runtime} />;
  };
  const browser = view.browserEgress as string;
  return (
    <Section id="profile-isolation" title={t("proxy.isolation.title")} hint={hasFingerprint ? undefined : t("proxy.isolation.hint")} info={t("proxy.isolation.info")}>
      <SettingsGroup agents="none" source="host" readOnly><div data-profile-isolation="">
        <SettingRow agents="none" source="host" readOnly label={t("proxy.isolation.browser")}>
          <span data-isolation-browser={browser} className="flex items-center gap-1 text-xs text-muted">
            {browser === "independent" ? <>{t("proxy.isolation.browser.independent")}<InfoTip>{t("proxy.isolation.browser.independentInfo")}</InfoTip></> : withCode(t, t("proxy.isolation.other"), browser)}
          </span>
        </SettingRow>
        {view.variants.map(row)}
      </div></SettingsGroup>
    </Section>
  );
}

/** The values that keep accounts or agents apart: only these have a version they start with. */
const SEPARATE: Record<Fact, ReadonlySet<string>> = { credential: new Set(["profile", "account"]), device: new Set(["account", "agent"]), runtimeEgress: new Set(["profile"]) };

/** What a fact says beside its value: from which version, or what it needs. */
function factNote(fact: Fact, code: string, runtime: string | undefined): { key: MessageKey; version?: string } | null {
  const since = runtime && Object.hasOwn(ISOLATION_SINCE, runtime) ? ISOLATION_SINCE[runtime]![fact] : undefined;
  if (fact === "runtimeEgress" && code === "host") return { key: "proxy.isolation.runtimeEgress.unsupported" };
  if (!since) return null;
  if (fact === "device" && code === "nativeHome") return { key: "proxy.isolation.device.needs", version: since };
  // Every host that shows this table reports a proxy setting from this version on; other unknowns are not about versions.
  if (fact === "runtimeEgress" && code === "unknown") return { key: "proxy.isolation.needs", version: since };
  return SEPARATE[fact].has(code) ? { key: "proxy.isolation.since", version: since } : null;
}

/** A fact as a row of the variant's list. `runtime`: absent when the variant is not in the account's list. */
function FactRow({ fact, variant, runtime, perAccount = false }: { fact: Fact; variant: Variant; runtime: string | undefined; /** Native with its own installation ID. */ perAccount?: boolean }) {
  const { t } = useI18n();
  const code = String(variant[fact]);
  const words = fact === "device" && code === "account" && perAccount
    ? ["proxy.isolation.fingerprint.account", "proxy.isolation.fingerprint.accountInfo"] as const
    : fact === "device" && code === "agent" && runtime === "kimi" ? ["proxy.isolation.device.agent", "proxy.isolation.device.agentKimiInfo"] as const
    : Object.hasOwn(VALUES[fact], code) ? VALUES[fact][code]
    : code === "unknown" ? (fact === "device" && runtime === "codex" ? ["proxy.isolation.device.unconfirmed", "proxy.isolation.device.unconfirmedInfo"] as const : ["proxy.isolation.notReported", "proxy.isolation.notReportedInfo"] as const)
    : undefined;
  const note = factNote(fact, code, runtime);
  return <>
    <dt className="text-subtle">{t(FACT_LABEL[fact])}</dt>
    <dd data-isolation-fact={fact} data-isolation-value={code} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <span className="inline-flex min-w-0 items-center gap-1">
        <span className="break-words">{words ? t(words[0]) : withCode(t, t("proxy.isolation.other"), code)}</span>
        {words && <InfoTip>{t(words[1])}</InfoTip>}
      </span>
      {note && <span className="text-subtle" data-isolation-note="">{t(note.key, note.version ? { version: note.version } : undefined)}</span>}
    </dd>
  </>;
}

const FACT_LIST = "grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 text-xs [overflow-wrap:anywhere]";

function VariantRow({ variant, label, runtime }: { variant: Variant; label: string; runtime?: string }) {
  return (
    <FormFields>
      <SettingRow agents="none" source="host" readOnly label={label}>
        <dl data-isolation-variant={variant.id} className={FACT_LIST}>
          {FACTS.map((fact) => <FactRow key={fact} fact={fact} variant={variant} runtime={runtime} />)}
        </dl>
      </SettingRow>
    </FormFields>
  );
}

const SOURCES: Record<ProfileFingerprint["installationIdSource"], MessageKey> = {
  profile: "proxy.isolation.fingerprint.profile", nativeHome: "proxy.isolation.fingerprint.nativeHome", unknown: "proxy.isolation.notReported",
};
const TELEMETRY: Record<ProfileFingerprint["telemetry"], MessageKey> = {
  off: "proxy.isolation.fingerprint.off", on: "proxy.isolation.fingerprint.on", unknown: "proxy.isolation.fingerprint.unverified",
};
const CHANNELS: Record<ProfileFingerprint["disabledChannels"][number], MessageKey> = {
  analytics: "proxy.isolation.fingerprint.analytics", statsig: "proxy.isolation.fingerprint.statsig",
  otel: "proxy.isolation.fingerprint.otel", feedback: "proxy.isolation.fingerprint.feedback",
  startupUpdateCheck: "proxy.isolation.fingerprint.startupUpdateCheck",
};

function FingerprintRow({ variant, label, fingerprint: fp }: { variant: Variant; label: string; fingerprint: ProfileFingerprint }) {
  const { t } = useI18n();
  const canCheck = useSlot("settings.page").some(e => e.item.page === "runtime" && e.mode === "show");
  const describe = (map: Record<string, MessageKey>, value: string) =>
    Object.hasOwn(map, value) ? t(map[value]!) : withCode(t, t("proxy.isolation.other"), value);
  const fact = (key: Fact) => <FactRow fact={key} variant={variant} runtime="codex" perAccount />;
  const source = describe(SOURCES, fp.installationIdSource);
  const id = fp.installationId;
  // A missing selection leaves both ID and source empty. Only a known source
  // distinguishes a failed ID read from an ID that was never looked up.
  const missingId = fp.installationIdSource === "profile" || fp.installationIdSource === "nativeHome"
    ? t("proxy.isolation.fingerprint.unreadable") : t("proxy.isolation.notReported");
  return (
    <FormFields>
      <SettingRow agents="none" source="host" readOnly label={label}>
        <dl data-isolation-variant={variant.id} data-profile-fingerprint="" className={FACT_LIST}>
          {fact("credential")}
          {fact("device")}
          <dt className="text-subtle">{t("proxy.isolation.fingerprint.installation")}</dt>
          <dd className="flex min-w-0">
            {id === "notGeneratedYet" ? t("proxy.isolation.fingerprint.pending") : id ? <IdCopy id={id} wrap attr="data-installation-id" /> : missingId}
          </dd>
          <dt className="text-subtle">{t("proxy.isolation.fingerprint.source")}</dt>
          <dd>{source}</dd>
          <dt className="text-subtle">{t("proxy.isolation.fingerprint.telemetry")}</dt>
          <dd>
            <span className="inline-flex items-center gap-1">
              {fp.telemetry === "unknown" && !fp.runtimeVersion ? t("proxy.isolation.fingerprint.noVersion") : describe(TELEMETRY, fp.telemetry)}
              {fp.telemetryScope === "managed" || fp.telemetryScope === "unknown"
                ? <InfoTip>{t(fp.telemetryScope === "managed" ? "proxy.isolation.fingerprint.managed" : "proxy.isolation.fingerprint.scopeUnknown")}</InfoTip>
                : withCode(t, t("proxy.isolation.other"), fp.telemetryScope)}
            </span>
            {fp.telemetry === "off" && !!fp.disabledChannels?.length && <div className="mt-0.5 text-muted">
              {fp.disabledChannels.map(code => describe(CHANNELS, code)).join(t("proxy.isolation.listSep"))}
            </div>}
          </dd>
          <dt className="text-subtle">{t("proxy.isolation.fingerprint.version")}</dt>
          <dd className="flex flex-wrap items-center gap-1">
            {fp.runtimeVersion || t("proxy.isolation.fingerprint.unknown")}<InfoTip>{t("proxy.isolation.fingerprint.versionInfo")}</InfoTip>
            {canCheck && (!fp.runtimeVersion || fp.telemetry === "unknown") && (
              <TextLink onClick={() => useApp.getState().openSettings("runtime")}>{t("shell.runtime")}</TextLink>
            )}
          </dd>
          {fp.userAgent && <><dt className="text-subtle">{t("proxy.isolation.fingerprint.ua")}</dt><dd>{fp.userAgent}</dd></>}
          {fact("runtimeEgress")}
        </dl>
      </SettingRow>
    </FormFields>
  );
}
