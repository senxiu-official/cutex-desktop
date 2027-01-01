// 设置 → 存储 → 成果库 (owner 2026-12-23: the 10 GiB store filled up; modelling projects are large). How much of the
// host's artifact store is used against its limit, the limit itself, and the size past which a file is registered by
// its path instead of copied (cutex `/v2/settings` artifacts.quotaBytes / maxBlobBytes, read at every publish so a
// change applies at once). One store per host, shared by every project; the Settings host decides which one.
// Shown only when the host reports the limits with their ranges (older cutex: nothing here).
import { useEffect, useRef, useState } from "react";
import { artifactLimitsOf, type ArtifactLimits, type ArtifactLimitValues, type ArtifactUsage } from "../../../../shared/artifactStore";
import { apiFor } from "../../bridge";
import { ErrorNote, NumberField, RefreshButton, ResetButton, Section, SettingRow } from "../../components/settings/Form";
import { uiFailure } from "../../lib/uiFailure";
import { useI18n } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { STORAGE_ANCHOR } from "../../lib/storageLinks";
import { useApp } from "../../store";
import { formatBytes } from "./model";

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

/** A byte range in whole units, kept inside the host's range (the number field takes whole numbers). */
export function unitRange(range: readonly [number, number], unit: number): [number, number] {
  return [Math.max(1, Math.ceil(range[0] / unit)), Math.floor(range[1] / unit)];
}

/** A size in the field's unit: whole units, one decimal below one unit (a limit set elsewhere, e.g. 500 MiB). */
export function inUnit(bytes: number, unit: number): number {
  return bytes < unit ? Math.round((bytes / unit) * 10) / 10 : Math.round(bytes / unit);
}

/** The host's limits and usage: read on open, a host switch and a reconnect; `save` PATCHes one or both limits. */
export function useArtifactLimits(hostId: string, enabled: boolean) {
  const { t } = useI18n();
  const epoch = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.conn?.epoch);
  const [read, setRead] = useState<{ hostId: string; limits: ArtifactLimits | null; usage: ArtifactUsage | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  // Every read / save takes a new request number; an answer applies only while its number is the latest, so a save
  // that a reconnect's read overtook neither overwrites the newer values nor keeps the card busy: the read releases it.
  const load = () => {
    const mine = ++request.current;
    setError(null);
    setBusy(false);
    const api = apiFor(hostId);
    Promise.all([api.getSettings(), api.artifactStoreUsage().catch(() => null)]).then(
      ([settings, usage]) => { if (request.current === mine) setRead({ hostId, limits: artifactLimitsOf(settings), usage }); },
      (e: unknown) => { if (request.current === mine) setError(uiFailure(t, e, "hostAction.readFailed")); },
    );
  };
  useEffect(() => {
    if (!enabled) return;
    load();
    return () => { request.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId, epoch, enabled]);
  const save = async (patch: Partial<ArtifactLimitValues>) => {
    const mine = ++request.current;
    setBusy(true);
    setError(null);
    try {
      const api = apiFor(hostId);
      const next = await api.patchSettings({ artifacts: patch });
      const usage = await api.artifactStoreUsage().catch(() => null);
      if (request.current === mine) setRead({ hostId, limits: artifactLimitsOf(next), usage });
    } catch (e) {
      if (request.current === mine) setError(uiFailure(t, e, "hostAction.saveFailed"));
    } finally {
      if (request.current === mine) setBusy(false);
    }
  };
  const mine = read?.hostId === hostId ? read : null;
  return { limits: mine?.limits ?? null, usage: mine?.usage ?? null, loaded: !!mine, error, busy, load, save };
}

export function ArtifactStoreSection({ hostId, connected }: { hostId: string; connected: boolean }) {
  const { t, locale } = useI18n();
  const store = useArtifactLimits(hostId, connected);
  if (!store.limits) return store.error && !store.loaded ? <Section id={settingsAnchorId(STORAGE_ANCHOR.artifacts)} title={t("storage.artifacts.title")}><ErrorNote onRetry={store.load} retryLabel={t("storage.retry")}>{store.error}</ErrorNote></Section> : null;
  const { value, defaults, range } = store.limits;
  const used = store.usage?.bytes ?? null;
  const share = used === null || value.quotaBytes <= 0 ? 0 : Math.min(100, (100 * used) / value.quotaBytes);
  const full = share >= 90;
  const quotaRange = unitRange(range.quotaBytes, GIB);
  const blobRange = unitRange(range.maxBlobBytes, MIB);
  const clampTo = (r: readonly [number, number], n: number) => Math.min(r[1], Math.max(r[0], n));
  return (
    <Section id={settingsAnchorId(STORAGE_ANCHOR.artifacts)} title={t("storage.artifacts.title")} info={t("storage.artifacts.info")}
      actions={<RefreshButton disabled={store.busy} onClick={store.load} />}>
      {store.error && <ErrorNote>{store.error}</ErrorNote>}
      <div className="space-y-1.5 py-3" data-testid="artifact-store-usage">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <span className="tabular-nums">{used === null ? t("storage.artifacts.usageUnknown") : t("storage.artifacts.usage", { used: formatBytes(used, locale), quota: formatBytes(value.quotaBytes, locale) })}</span>
          {used !== null && <span className={`text-xs tabular-nums ${full ? "text-warn-text" : "text-muted"}`}>{t("storage.artifacts.percent", { n: Math.round(share) })}</span>}
        </div>
        {/* Usage unknown: no value for assistive technology rather than a false 0%. */}
        <div role="progressbar" aria-label={t("storage.artifacts.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={used === null ? undefined : Math.round(share)} className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-surface-2">
          <span className={`block h-full rounded-full ${full ? "bg-warn" : "bg-accent/70"}`} style={{ width: `${share}%` }} />
        </div>
        {store.usage && <p className="text-xs text-subtle">{t("storage.artifacts.counts", { artifacts: store.usage.artifacts.toLocaleString(locale), versions: store.usage.versions.toLocaleString(locale) })}</p>}
      </div>
      <SettingRow agents="now" source="host" label={t("storage.artifacts.quota")} hint={t("storage.artifacts.quotaHint", { min: formatBytes(quotaRange[0] * GIB, locale), max: formatBytes(quotaRange[1] * GIB, locale) })}
        reset={<ResetButton disabled={store.busy || value.quotaBytes === defaults.quotaBytes} onClick={() => void store.save({ quotaBytes: defaults.quotaBytes })} />}>
        <NumberField label={t("storage.artifacts.quota")} value={inUnit(value.quotaBytes, GIB)} range={quotaRange} unit="GiB" disabled={store.busy || !connected}
          onCommit={(v) => (v == null ? undefined : store.save({ quotaBytes: clampTo(range.quotaBytes, Math.round(v * GIB)) }))} />
      </SettingRow>
      <SettingRow agents="now" source="host" label={t("storage.artifacts.maxBlob")} hint={t("storage.artifacts.maxBlobHint")} info={t("storage.artifacts.maxBlobInfo")}
        reset={<ResetButton disabled={store.busy || value.maxBlobBytes === defaults.maxBlobBytes} onClick={() => void store.save({ maxBlobBytes: defaults.maxBlobBytes })} />}>
        <NumberField label={t("storage.artifacts.maxBlob")} value={inUnit(value.maxBlobBytes, MIB)} range={blobRange} unit="MiB" disabled={store.busy || !connected}
          onCommit={(v) => (v == null ? undefined : store.save({ maxBlobBytes: clampTo(range.maxBlobBytes, Math.round(v * MIB)) }))} />
      </SettingRow>
    </Section>
  );
}
