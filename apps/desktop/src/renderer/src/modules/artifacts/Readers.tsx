// The 读者 tab of an artifact (modules/artifacts/readerLog.ts; capability artifact-version-notices): per version, newest
// first, whether the readers of older versions were told about it, 「通知读过的人」 when they were not (disabled with the
// reason on hover otherwise), then who read that version and when. Agents by name; the raw session id only when the
// name cannot be resolved.
import { useMemo, useState } from "react";
import type { ArtifactDetail, ArtifactRead } from "../../../../shared/artifactStore";
import { EntityMention } from "../../components/EntityIcon";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import { sidebarOf, useApp } from "../../store";
import { notifyState, readerName, readersFrom, readersOfVersion } from "./readerLog";
import { notifyReaders } from "./store";

const seconds = (iso: string) => Date.parse(iso) / 1000;

export function Readers({ hostId, detail, reads, more }: { hostId: string; detail: ArtifactDetail; reads: readonly ArtifactRead[]; more: boolean }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const names = useMemo(() => new Map([...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].map((r) => [r.cutexSessionId, r.displayName])), [sidebar]);
  const readers = useMemo(() => readersFrom(reads), [reads]);
  // Versions this window asked cutex to notify about (its `notifiedAt` follows once cutex sent the notice).
  const [requested, setRequested] = useState<ReadonlySet<number>>(() => new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const when = (iso: string) => <span title={formatAbsolute(seconds(iso))}>{formatWhen(seconds(iso), now, locale)}</span>;
  const notify = async (version: number) => {
    setBusy(version);
    try {
      const r = await notifyReaders(hostId, detail.artifact.artifactId, version);
      if (r.ok) setRequested((s) => new Set(s).add(version));
      else useApp.getState().notify(t("artifacts.readers.notifyFailed", { error: r.error.message || r.error.code }), "error");
    } catch (e) {
      useApp.getState().notify(t("artifacts.readers.notifyFailed", { error: e instanceof Error ? e.message : String(e) }), "error");
    } finally {
      setBusy(null);
    }
  };
  const latest = detail.artifact.latestVersion;
  return (
    <div className="flex flex-col gap-2 px-2 pt-2 text-xs" data-artifact-readers="">
      {detail.versions.map((v) => {
        const state = notifyState(detail, readers, v.version, requested.has(v.version));
        const rows = readersOfVersion(readers, v.version);
        const reason = state.kind === "none" ? t("artifacts.readers.noOlder") : state.kind === "sent" || state.kind === "pending" ? t("artifacts.readers.alreadySent") : undefined;
        return (
          <section key={v.version} className="rounded-lg border border-border/60 bg-surface px-2 py-1.5" data-readers-version={v.version} data-notify={state.kind}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 font-medium tabular-nums">v{v.version}</span>
              {v.version === latest && <span className="shrink-0 text-subtle">{t("artifacts.latestTab")}</span>}
              <span className="min-w-0 flex-1 truncate text-subtle" data-readers-notice="">
                {state.kind === "sent" ? <>{t("artifacts.readers.sent")} · {when(state.at)}</> : state.kind === "pending" ? t("artifacts.readers.pending") : state.kind === "ready" ? t("artifacts.readers.notSent", { n: state.count }) : null}
              </span>
              {/* Disabled with its reason on hover (feedback-disabled-button-reason); the span carries the tooltip. */}
              <span title={reason} className="shrink-0">
                <Button size="sm" disabled={state.kind !== "ready" || busy !== null} onClick={() => void notify(v.version)} data-readers-notify="">
                  {t("artifacts.readers.notify")}
                </Button>
              </span>
            </div>
            {rows.length ? (
              <ul className="mt-1 flex flex-col gap-0.5">
                {rows.map((r) => {
                  const who = readerName(r.sessionId, (id) => names.get(id));
                  return (
                    <li key={r.sessionId} className="flex min-w-0 items-center gap-1.5 text-muted" data-reader={r.sessionId}>
                      <span className={`min-w-0 flex-1 truncate ${who.raw ? "font-mono text-subtle" : ""}`}>
                        {who.raw ? who.name : <EntityMention plain entity={{ kind: "agent", id: r.sessionId, name: who.name }} hostId={hostId}>{who.name}</EntityMention>}
                      </span>
                      <span className="shrink-0 text-subtle tabular-nums">{t("artifacts.readers.readAt")} · {when(r.readAt)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-1 text-subtle">{t("artifacts.readers.noneForVersion")}</p>
            )}
          </section>
        );
      })}
      {more && <p className="px-1 text-subtle">{t("artifacts.readers.more")}</p>}
    </div>
  );
}
